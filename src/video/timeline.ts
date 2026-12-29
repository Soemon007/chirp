import { redactSecrets } from '../core/redact';
import type { PostEvidence } from '../posts/types';
import { captionWordsMatch, clipTime, creatorSpeed, revealFrame, storyFps, storySampleRate } from './pacing';
import { spokenLine, type RenderMetric, type RenderShot, type RenderVisual, type SpokenWord, type StoryRender,
  type Transition, type VideoFormat } from './types';

const minReadFrames = 22;
const minShotFrames = 31;
const clickSpacing = 3 * storyFps;
export const clickFrames = 3;

export function metricsFor(fact: PostEvidence): RenderMetric[] {
  const metric = fact.metric;
  const rows: RenderMetric[] = [];
  const add = (label: string, phrases: string[], conditions: string) => {
    if ([label, conditions].some((text) => redactSecrets(text) !== text) || label.length > 66) return;
    rows.push({ label, phrases, conditions: conditions.slice(0, 125), sourceId: fact.entity_id });
  };
  if (metric && Number.isFinite(metric.value) && metric.unit) {
    const comparison = fact.text.match(/\b(?:from)\s+(\d+(?:\.\d+)?)\s*(?:[\p{L}%]+\s+)?(?:to|down to)\s+(\d+(?:\.\d+)?)/iu);
    if (comparison && Number(comparison[2]) === metric.value && typeof metric.conditions === 'string' && metric.conditions.trim()) {
      add(`Before · ${comparison[1]} ${metric.unit}`, [`from ${comparison[1]}`, comparison[1]!], metric.conditions);
      add(`After · ${metric.value} ${metric.unit}`, [`to ${metric.value}`, String(metric.value)], metric.conditions);
    } else {
      add(`${metric.value} ${metric.unit}`, [`${metric.value} ${metric.unit}`, String(metric.value)], metric.conditions || '');
    }
  } else if (fact.outcome === 'success' || fact.outcome === 'failure') {
    const conditions = /\b(?:synthetic fixture|synthetic replay|in-memory demo|local fixture)\b/iu.exec(fact.text)?.[0] ?? '';
    // Copy short quantity phrases verbatim from verified outcomes when there is no separate metric record.
    for (const match of fact.text.matchAll(/\b\d+(?:\.\d+)?\s+(?:ledger writes|unique writes|writes|retries skipped|duplicates skipped)\b/giu)) {
      add(match[0], [match[0]], conditions);
    }
  }
  return rows.slice(0, 3);
}

export interface CompiledScene {
  visual?: RenderVisual;
  from: number;
  to: number;
  sourceFrom: number;
  sourceTo: number;
  cue?: { frame: number; at: number };
  cueSourceMs?: number;
  hold?: 'verified_frame' | 'reflection';
  transition: Transition;
}
interface CompiledBeat {
  shot: RenderShot;
  from: number;
  to: number;
  speechFrames: number;
  words: SpokenWord[];
  captionsAligned: boolean;
  scenes: CompiledScene[];
  metrics: { metric: RenderMetric; frame: number; synced: boolean }[];
}

export interface TimelineDiagnostics {
  format: VideoFormat;
  duration: number;
  narrationDuration: number | null;
  plannedPausesMs: number[][];
  measuredPausesMs: number[][];
  measuredTailPausesMs: number[];
  beats: { role: string; evidenceId: string; claim: string; start: number; end: number;
    shots: { assetId?: string; facecamId?: string; focusRegionId?: string; role?: string; layout?: string; start: number; end: number;
      sourceFromMs: number; sourceToMs: number; transition: Transition; sourceCueMs?: number; spokenCue?: number;
      hold?: CompiledScene['hold'] }[];
    metrics: { text: string; evidenceId: string; time: number; aligned: boolean }[] }[];
  effects: { time: number; gain: number; flash: boolean }[];
  warnings: string[];
}

function distinctVisuals(shot: RenderShot, count: number, warnings: string[]) {
  const visuals = shot.visuals.filter((visual) => {
    if (!visual.reveal?.outcome && visual.media.kind === 'clip' && ['failure', 'success', 'metric'].includes(visual.shot.role)) {
      warnings.push(`Outcome clip ${visual.shot.assetId} needs a verified source cue; used other evidence.`);
      return false;
    }
    return true;
  });
  const max = Math.max(1, Math.floor(count / minShotFrames));
  if (visuals.length > max) warnings.push(`Beat ${shot.beat.id}: retained ${max} of ${visuals.length} shots for reading time.`);
  const evidence = visuals.find((visual) => ['evidence', 'failure', 'success', 'metric'].includes(visual.shot.role));
  if (evidence && visuals.indexOf(evidence) >= max) {
    return [...visuals.slice(0, max - 1), evidence];
  }
  return visuals.slice(0, max);
}

function compileScene(visual: RenderVisual | undefined, from: number, to: number, spokenCue: number | undefined,
  verifiedStill: RenderVisual | undefined, warnings: string[]): CompiledScene {
  const scene: CompiledScene = { visual, from, to, sourceFrom: (visual?.shot.sourceFromMs ?? 0) / 1000,
    sourceTo: (visual?.shot.sourceToMs ?? 0) / 1000, transition: 'hard_cut' };
  const reveal = visual?.reveal;
  if (!reveal || visual.media.kind !== 'clip') return scene;
  const last = Math.max(scene.sourceFrom, scene.sourceTo - 1 / storyFps);
  if (reveal.at < scene.sourceFrom || reveal.at > last) {
    if (!reveal.outcome) return scene;
    warnings.push(`Cue outside trim for ${visual.shot.assetId}; used ${verifiedStill ? 'a verified still' : 'an evidence card'}.`);
    return { ...scene, visual: verifiedStill, sourceFrom: 0, sourceTo: 0 };
  }
  scene.cueSourceMs = reveal.at * 1000;
  if (spokenCue !== undefined && spokenCue >= from && spokenCue <= to - minReadFrames) {
    scene.cue = { frame: spokenCue - from, at: reveal.at - scene.sourceFrom };
  } else if (reveal.outcome) {
    if (verifiedStill) {
      warnings.push(`No usable spoken cue for ${visual.shot.assetId}; used a verified still.`);
      return { ...scene, visual: verifiedStill, sourceFrom: 0, sourceTo: 0 };
    }
    scene.sourceFrom = scene.sourceTo = reveal.at;
    scene.hold = 'verified_frame';
    warnings.push(`No usable spoken cue for ${visual.shot.assetId}; held the verified result frame.`);
  }
  return scene;
}

/** Clean narration supplies the frame clock. All cuts, source seeks and effects share that clock. */
export function compileTimeline(edit: StoryRender) {
  const warnings: string[] = [...(edit.warnings ?? [])];
  const counts = edit.audio?.frames ?? edit.shots.map((shot) => Math.ceil(storyFps * Math.max(0.8, shot.beat.seconds / creatorSpeed)));
  if (counts.length !== edit.shots.length || counts.some((count) => !Number.isInteger(count) || count < 1)) throw new Error('The narration does not match the storyboard.');
  let cursor = 0;
  let lastClick = -Infinity;
  let previous: CompiledScene | undefined;
  let payoff: CompiledScene | undefined;
  const effects: TimelineDiagnostics['effects'] = [];
  const beats: CompiledBeat[] = edit.shots.map((shot, index) => {
    const count = counts[index]!;
    const speechFrames = edit.audio ? Math.ceil(edit.audio.speechEnds[index]! * storyFps) : count;
    const offset = cursor / storyFps, end = (cursor + count) / storyFps;
    const words = edit.audio?.words?.filter((word) => (word.start + word.end) / 2 >= offset && (word.start + word.end) / 2 < end)
      .map((word) => ({ ...word, start: Math.max(0, word.start - offset), end: Math.min(end, word.end) - offset })) ?? [];
    const captionsAligned = captionWordsMatch(spokenLine(shot.beat), words, count / storyFps);
    const visuals = distinctVisuals(shot, count, warnings);
    const desired = visuals.map((visual) => visual.shot.preferredDurationMs ?? (visual.shot.role === 'atmosphere' ? 1600 : 2600));
    const sum = desired.reduce((total, value) => total + value, 0);
    const timings = visuals.map((visual) => {
      if (visual.media.kind !== 'clip' || !visual.reveal) return undefined;
      const { outcome, phrases } = visual.reveal;
      if (!outcome) return revealFrame(phrases, words, storyFps, count / storyFps);
      // Without exact caption pages, use the verified result throughout the shot.
      if (!captionsAligned) return undefined;
      // A later quantity must not delay completion beyond an earlier spoken outcome.
      const hits = phrases.flatMap((phrase) => {
        const match = revealFrame([phrase], words, storyFps, count / storyFps);
        return match === undefined ? [] : [match];
      });
      return hits.length ? Math.min(...hits) : undefined;
    });
    let local = 0;
    const carry = shot.beat.role === 'reflection' && !visuals.length && !shot.beat.diagram ? payoff : undefined;
    const scenes = (visuals.length ? visuals : [undefined]).map((visual, i, all) => {
      const left = all.length - i - 1;
      const min = Math.min(minShotFrames, count);
      const proportion = desired[i] ?? 0;
      const ideal = local + min + Math.round((count - min * all.length) * proportion / (sum || 1));
      const nextCue = timings[i + 1];
      const ownCue = timings[i];
      const minEnd = Math.max(local + min, ownCue !== undefined ? ownCue + minReadFrames : 0);
      const maxEnd = count - left * min;
      const bound = nextCue !== undefined ? Math.min(ideal, nextCue) : ideal;
      const next = left === 0 ? count : Math.min(maxEnd, Math.max(minEnd, bound));
      const verifiedStill = visual?.reveal?.outcome ? shot.visuals.find((item) =>
        item.media.kind === 'still' && item.shot.role === visual.reveal!.outcome) : undefined;
      const scene = compileScene(visual, local, next, ownCue, verifiedStill, warnings);
      const cut = cursor + local;
      const requested = visual?.shot.transitionIn;
      if (edit.style.effects && !edit.style.reducedMotion && cut === 0) {
        scene.transition = 'title_enter';
      } else if (edit.style.effects && requested === 'camera_click' && previous?.visual?.media.kind === 'still' &&
        scene.visual?.media.kind === 'still' && cut - lastClick >= clickSpacing && next - local >= minShotFrames &&
        cut >= storyFps * 0.9 && shot.beat.role !== 'reflection') {
        const flash = edit.style.flash && !edit.style.reducedMotion;
        scene.transition = 'camera_click';
        lastClick = cut;
        effects.push({ time: cut / storyFps, gain: edit.style.clickVolume, flash });
      } else if (edit.style.effects && !edit.style.reducedMotion && requested === 'push_in' && scene.visual?.focus) {
        scene.transition = 'push_in';
      } else if (edit.style.effects && !edit.style.reducedMotion && (requested === 'quick_fade' || shot.beat.role === 'reflection')) {
        scene.transition = 'quick_fade';
      } else if (edit.style.effects && !edit.style.reducedMotion && requested === 'metric_reveal' && shot.metrics.length) {
        scene.transition = 'metric_reveal';
      }
      if (carry) {
        const at = carry.visual?.media.kind === 'clip' ? (carry.cueSourceMs ?? carry.sourceFrom * 1000) / 1000 : 0;
        scene.visual = carry.visual && { ...carry.visual, reveal: undefined, facecam: undefined };
        scene.sourceFrom = scene.sourceTo = at;
        scene.hold = 'reflection';
      }
      local = next;
      previous = scene;
      return scene;
    });
    payoff = shot.beat.role === 'payoff' ? scenes.findLast((scene) => {
      const role = scene.visual?.shot.role;
      return (role === 'success' || role === 'metric') && (scene.visual?.media.kind === 'still' || scene.cueSourceMs !== undefined);
    }) ?? payoff : undefined;
    const metrics = shot.metrics.flatMap((metric) => {
      const match = revealFrame(metric.phrases, words, storyFps, count / storyFps);
      if (match !== undefined && match <= count - minReadFrames) return [{ metric, frame: match, synced: true }];
      // Keep verified metrics available with captions-only or unaligned narration as a static comparison.
      if (!words.length && count >= minReadFrames) return [{ metric, frame: 0, synced: false }];
      return [];
    });
    const compiled = { shot, from: cursor, to: cursor + count, speechFrames, words, captionsAligned, scenes, metrics };
    cursor += count;
    return compiled;
  });
  if (cursor < 1 || cursor > 90 * storyFps) throw new Error('Keep the total timeline between one and 90 seconds.');
  const diagnostics: TimelineDiagnostics = {
    format: edit.format,
    duration: cursor / storyFps, narrationDuration: edit.audio ? cursor / storyFps : null,
    plannedPausesMs: edit.shots.map(({ beat }) => beat.prosody?.clauses.map((clause) => clause.pauseAfterMs) ?? []),
    measuredPausesMs: edit.audio?.pausesMs ?? [],
    measuredTailPausesMs: edit.audio ? beats.map((beat, index) =>
      Math.round(((beat.to - beat.from) / storyFps - edit.audio!.speechEnds[index]!) * 1000)) : [],
    beats: beats.map((beat) => ({ role: beat.shot.beat.role ?? beat.shot.beat.label, evidenceId: beat.shot.beat.sourceId,
      claim: spokenLine(beat.shot.beat), start: beat.from / storyFps, end: beat.to / storyFps,
      shots: beat.scenes.map((scene) => ({ assetId: scene.visual?.shot.assetId, facecamId: scene.visual?.shot.facecamId,
        focusRegionId: scene.visual?.shot.focusRegionId, role: scene.visual?.shot.role, layout: scene.visual?.shot.layout,
        start: (beat.from + scene.from) / storyFps, end: (beat.from + scene.to) / storyFps,
        sourceFromMs: Math.round(sourceTime(scene, 0) * 1000),
        sourceToMs: Math.round(sourceTime(scene, scene.to - scene.from - 1) * 1000), transition: scene.transition,
        sourceCueMs: scene.cueSourceMs, spokenCue: scene.cue ? (beat.from + scene.from + scene.cue.frame) / storyFps : undefined,
        hold: scene.hold })),
      metrics: beat.metrics.map(({ metric, frame, synced }) => ({ text: metric.label, evidenceId: metric.sourceId,
        time: (beat.from + frame) / storyFps, aligned: synced })) })),
    effects, warnings,
  };
  const syncedReveals = beats.reduce((total, beat) => total + beat.scenes.filter((scene) => scene.cue).length +
    beat.metrics.filter((metric) => metric.synced).length, 0);
  return { beats, frames: cursor, effects, diagnostics, syncedReveals };
}

export function sourceTime(scene: CompiledScene, frame: number) {
  const span = Math.max(0, scene.sourceTo - scene.sourceFrom - 1 / storyFps);
  return scene.sourceFrom + clipTime(frame, storyFps, span, scene.cue);
}

/** Original procedural shutter, generated from two damped mechanical impulses and filtered noise. */
export function mixShutter(samples: Float32Array, effects: TimelineDiagnostics['effects']) {
  for (const effect of effects) {
    const start = Math.round(effect.time * storySampleRate);
    const length = Math.min(samples.length - start, Math.round(storySampleRate * 0.105));
    let seed = 72391, previous = 0;
    for (let i = 0; i < length; i++) {
      const t = i / storySampleRate;
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const noise = seed / 0x80000000 - 1;
      const high = (noise - previous) * 0.45;
      previous = noise;
      const second = Math.max(0, t - 0.037);
      const envelope = Math.min(1, t * 1400) * Math.exp(-t * 100) +
        0.58 * Math.min(1, second * 1300) * Math.exp(-second * 122);
      const click = (high * 0.8 + Math.sin(t * 3400) * 0.2) * envelope * effect.gain;
      const value = samples[start + i]! + click;
      samples[start + i] = Math.max(-0.985, Math.min(0.985, value));
    }
  }
}
