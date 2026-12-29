import { redactSecrets } from '../core/redact';
import type { PostEvidence } from '../posts/types';
import { defaultStoryStyle, layouts, shotRoles, spokenLine, transitions, validRegion, type FocusRegion, type MediaAsset, type OpeningTitle,
  type ShotRole, type StoryDiagram, type StoryShot, type StoryStyle, type VideoBeat, type VideoPlan, type VisualCue } from './types';

export function assetRoles(asset: MediaAsset): ShotRole[] {
  const named = asset.roles ?? asset.visual?.roles;
  if (named?.length) return named.filter((role) => shotRoles.includes(role));
  const label = asset.label.toLowerCase();
  if (/(?:candid|webcam|face[ -]?cam)/u.test(label)) return ['atmosphere'];
  if (/(?:project (?:goal|brief)|readme|acceptance criteria)/u.test(label)) return ['context'];
  if (asset.relation === 'proof') return ['evidence'];
  if (asset.relation === 'later_demo') return ['demo'];
  if (asset.kind === 'clip' && /coding|editing|typing|implementation/u.test(label)) return ['process'];
  return [];
}

export function eligibleShot(asset: MediaAsset, fact: PostEvidence) {
  if (asset.review !== 'approved' || (asset.expiresAt && !(Date.parse(asset.expiresAt) > Date.now()))) return false;
  const roles = assetRoles(asset);
  if (asset.relation === 'proof') {
    if (asset.eventId !== fact.eventId || roles.includes('atmosphere')) return false;
    const cueTypes = new Set(visualCues(asset).map((cue) => cue.type));
    const legacy = asset.reveal?.words.join(' ') ?? '';
    if (/\bfail(?:s|ed|ure)?\b/iu.test(legacy)) cueTypes.add('failure');
    if (/\bpass(?:es|ed)?\b/iu.test(legacy)) cueTypes.add('success');
    if (roles.includes('metric') || /\b(?:benchmark|latency comparison)\b/iu.test(asset.label)) cueTypes.add('metric');
    if (roles.includes('failure')) cueTypes.add('failure');
    if (roles.includes('success')) cueTypes.add('success');
    const outcome = fact.entity_type === 'metric' ? 'metric' : fact.outcome;
    if (cueTypes.has('success') || cueTypes.has('failure') || cueTypes.has('metric')) {
      return outcome === 'success' || outcome === 'failure' || outcome === 'metric' ? cueTypes.has(outcome) : false;
    }
    return true;
  }
  return asset.eventId === fact.eventId || asset.relation === 'later_demo' ||
    roles.some((role) => role === 'context' || role === 'atmosphere');
}

export function focusRegions(asset: MediaAsset): FocusRegion[] {
  return [...(asset.focusRegions ?? []), ...(asset.visual?.focusRegions ?? [])]
    .filter((region) => region && typeof region.id === 'string' && validRegion(region.rect) &&
      ['error', 'code', 'metric', 'interface', 'subject'].includes(region.type) &&
      Number.isFinite(region.confidence) && region.confidence >= 0 && region.confidence <= 1);
}

export function visualCues(asset: MediaAsset): VisualCue[] {
  return (asset.visualCues ?? []).filter((cue) => cue && typeof cue.id === 'string' &&
    ['failure', 'success', 'metric', 'process'].includes(cue.type) &&
    Number.isFinite(cue.sourceTimeMs) && cue.sourceTimeMs >= 0 && cue.sourceTimeMs < asset.seconds * 1000 &&
    Array.isArray(cue.phrases) && cue.phrases.length > 0 && cue.phrases.every((phrase) =>
      typeof phrase === 'string' && phrase.length <= 80 && !!phrase.trim() && redactSecrets(phrase) === phrase));
}

export function shotRole(asset: MediaAsset, fact: PostEvidence): ShotRole {
  const roles = assetRoles(asset);
  if (asset.relation === 'proof' && asset.eventId === fact.eventId) {
    return fact.entity_type === 'metric' ? 'metric' : fact.outcome === 'failure' || fact.outcome === 'success' ? fact.outcome : 'evidence';
  }
  return roles.find((role) => ['context', 'process', 'atmosphere', 'demo', 'architecture'].includes(role)) ??
    (asset.kind === 'clip' ? 'process' : 'context');
}

export function makeShot(asset: MediaAsset, fact: PostEvidence, seconds: number): StoryShot {
  const role = shotRole(asset, fact);
  const focusType = role === 'failure' ? 'error' : role === 'metric' || role === 'success' ? 'metric'
    : fact.entity_type === 'approach' || role === 'process' ? 'code' : 'interface';
  const focus = focusRegions(asset).filter((region) => region.confidence >= 0.7)
    .sort((a, b) => Number(b.type === focusType) - Number(a.type === focusType) || b.confidence - a.confidence)[0];
  const cues = visualCues(asset);
  const cue = cues.find((cue) => cue.type === role);
  const from = role === 'process' ? cue?.sourceTimeMs ?? 0 : 0;
  const outcomeBoundary = role === 'process' ? cues.filter((item) => item.type !== 'process' && item.sourceTimeMs > from)
    .reduce((end, item) => Math.min(end, item.sourceTimeMs), asset.seconds * 1000) : asset.seconds * 1000;
  const to = asset.kind === 'clip' ? Math.min(outcomeBoundary,
    Math.max(from + seconds * 1000, (cue?.sourceTimeMs ?? (asset.reveal?.at ?? 0) * 1000) + 700)) : 0;
  return { assetId: asset.id, role, layout: role === 'atmosphere' ? 'full_screen_candid' : role === 'metric' ? 'metric_reveal'
    : asset.kind === 'clip' ? 'focused_screen' : role === 'context' ? 'screenshot_montage' : 'focused_screenshot',
    sourceFromMs: from, sourceToMs: to, focusRegionId: focus?.id,
    ...(cue && { reveal: { sourceCueId: cue.id, spokenPhrase: cue.phrases[0]! } }) };
}

/** V1 source offsets are seconds. A present V2 shots array is authoritative, including an empty array. */
export function beatShots(beat: VideoBeat, assets: MediaAsset[] = [], fact?: PostEvidence): StoryShot[] {
  if (Array.isArray(beat.shots)) return beat.shots;
  if (!beat.assetId) return [];
  const asset = assets.find((item) => item.id === beat.assetId);
  const base = asset && fact ? makeShot(asset, fact, beat.seconds) : {
    assetId: beat.assetId, role: 'evidence' as const, layout: 'focused_screenshot' as const,
  };
  return [{ ...base, sourceFromMs: beat.from * 1000, sourceToMs: beat.to * 1000, manualCue: beat.reveal }];
}

export function setBeatShots(beat: VideoBeat, shots: StoryShot[]) {
  beat.shots = shots;
  beat.assetId = shots[0]?.assetId ?? null;
  beat.from = (shots[0]?.sourceFromMs ?? 0) / 1000;
  beat.to = (shots[0]?.sourceToMs ?? 0) / 1000;
}

export const shotAssetIds = (shot: StoryShot) => shot.facecamId ? [shot.assetId, shot.facecamId] : [shot.assetId];

export function shotProblem(shot: StoryShot, fact: PostEvidence, assets: MediaAsset[]): string | undefined {
  const asset = assets.find((item) => item.id === shot.assetId);
  if (!asset || !eligibleShot(asset, fact)) return 'Replace or remove an unavailable shot.';
  if (shot.role !== shotRole(asset, fact) || !layouts.includes(shot.layout) ||
    (shot.transitionIn !== undefined && !transitions.includes(shot.transitionIn))) return 'Choose a supported visual role, layout and transition.';
  const { sourceFromMs: from, sourceToMs: to } = shot;
  if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 ||
    (asset.kind === 'clip' ? to <= from || to > asset.seconds * 1000 + 0.001 : from !== 0 || to !== 0)) {
    return 'The selected trim is outside the clip.';
  }
  if (shot.preferredDurationMs !== undefined && (!Number.isFinite(shot.preferredDurationMs) ||
    shot.preferredDurationMs < 500 || shot.preferredDurationMs > 15000)) return 'Choose a valid shot duration.';
  if (shot.focusRegionId !== undefined && !focusRegions(asset).some((focus) => focus.id === shot.focusRegionId)) return 'That focus region is unavailable.';
  const facecamLayout = shot.layout === 'screen_with_facecam' || shot.layout === 'screen_candid_split';
  if (shot.facecamId || facecamLayout) {
    const facecam = assets.find((item) => item.id === shot.facecamId);
    if (!facecamLayout || asset.kind !== 'clip' || shot.role !== 'process' || !facecam ||
      facecam.id === asset.id || facecam.kind !== 'clip' || !eligibleShot(facecam, fact) || !assetRoles(facecam).includes('atmosphere')) {
      return 'Choose an approved candid clip for the face-cam.';
    }
  }
  if (shot.reveal) {
    const cue = visualCues(asset).find((cue) => cue.id === shot.reveal?.sourceCueId);
    if (asset.kind !== 'clip' || !cue || cue.type !== shot.role || cue.sourceTimeMs < from || cue.sourceTimeMs >= to ||
      typeof shot.reveal.spokenPhrase !== 'string' || !shot.reveal.spokenPhrase.trim() ||
      shot.reveal.spokenPhrase.length > 80 || redactSecrets(shot.reveal.spokenPhrase) !== shot.reveal.spokenPhrase) {
      return 'Choose a verified visual cue within the clip trim.';
    }
  }
  if (shot.manualCue && (asset.kind !== 'clip' || !Number.isFinite(shot.manualCue.at) ||
    shot.manualCue.at * 1000 < from || shot.manualCue.at * 1000 >= to ||
    typeof shot.manualCue.phrase !== 'string' || !shot.manualCue.phrase.trim() || shot.manualCue.phrase.length > 80 ||
    redactSecrets(shot.manualCue.phrase) !== shot.manualCue.phrase)) return 'The marked cue is outside the selected clip.';
}

export function storyStyle(style: StoryStyle | undefined): StoryStyle {
  return {
    effects: typeof style?.effects === 'boolean' ? style.effects : defaultStoryStyle.effects,
    flash: typeof style?.flash === 'boolean' ? style.flash : defaultStoryStyle.flash,
    reducedMotion: style?.reducedMotion === true,
    clickVolume: typeof style?.clickVolume === 'number' && Number.isFinite(style.clickVolume) ?
      Math.max(0, Math.min(0.25, style.clickVolume)) : defaultStoryStyle.clickVolume,
  };
}

export function openingTitle(opening: OpeningTitle | undefined, title: string): OpeningTitle {
  const safe = (value: unknown, max: number) => typeof value === 'string' ?
    redactSecrets(value).replace(/[\r\n]+/gu, ' ').trim().slice(0, max) : '';
  const fallback = safe(title, 68) || 'Build story';
  return {
    projectName: safe(opening?.projectName, 64) || fallback,
    displayTitle: safe(opening?.displayTitle, 68) || fallback,
    animation: opening?.animation === 'subtle_scale' || opening?.animation === 'slide' ? opening.animation : 'fade',
    durationMs: typeof opening?.durationMs === 'number' && Number.isFinite(opening.durationMs) ?
      Math.max(700, Math.min(1200, opening.durationMs)) : 900,
  };
}

export function openingForPlan(plan: VideoPlan, projectName?: string): OpeningTitle {
  const opening = openingTitle(plan.opening, projectName || plan.title);
  if (plan.version === 1 && !projectName) return opening;
  const first = plan.beats[0];
  if (plan.opening?.hookSourceId && plan.opening.hookSourceId === first?.sourceId) return opening;
  const spoken = first && spokenLine(first);
  // Older plans may have picked their title from the payoff. Reuse a short, verified
  // spoken question if there is one, or open on the project name.
  return { ...opening, displayTitle: spoken && spoken.length <= 68 && spoken.endsWith('?') ? spoken : opening.projectName };
}

export function validDiagram(diagram: StoryDiagram, facts: PostEvidence[]) {
  if (!Array.isArray(diagram.nodes) || !Array.isArray(diagram.edges) || diagram.nodes.length < 2 || diagram.nodes.length > 4 ||
    diagram.edges.length < 1 || diagram.edges.length > 4) return false;
  const ids = new Set(diagram.nodes.map((node) => node.id));
  const supported = (sourceId: string, label: string) => typeof label === 'string' && label.length <= 38 &&
    !!facts.find((fact) => fact.entity_id === sourceId && fact.text.toLowerCase().includes(label.toLowerCase()));
  return ids.size === diagram.nodes.length && diagram.nodes.every((node) => /^[a-z0-9_-]{1,24}$/iu.test(node.id) &&
    !!node.label && supported(node.sourceId, node.label)) && diagram.edges.every((edge) => edge.from !== edge.to && ids.has(edge.from) &&
    ids.has(edge.to) && !!edge.label && supported(edge.sourceId, edge.label));
}

export function refreshHook(plan: VideoPlan) {
  if (plan.version === 1) return plan;
  const beat = plan.beats[0]!;
  const type = plan.hook?.beatId === beat.id ? plan.hook.type : 'curiosity';
  return { ...plan, hook: { type, beatId: beat.id, line: spokenLine(beat), sourceIds: [beat.sourceId],
    visualCandidates: beatShots(beat).map((shot) => shot.assetId) } };
}
