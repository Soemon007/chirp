import { describe, expect, it } from 'vitest';
import { checkPlan, direct } from '../../src/video/director';
import { landscapeCrop } from '../../src/studio/landscape-scene';
import { safeSpoken } from '../../src/video/narration';
import { captionCueBreaks } from '../../src/video/pacing';
import { beatShots, makeShot, openingForPlan, shotProblem } from '../../src/video/storyboard';
import { compileTimeline, metricsFor, mixShutter, sourceTime } from '../../src/video/timeline';
import { defaultStoryStyle, type MediaAsset, type RenderVisual, type StoryRender, type VideoBeat, type VideoSource } from '../../src/video/types';

const fixture: VideoSource = {
  projectId: 'writer', planId: 'plan', draftId: 'draft', language: 'english', title: 'Saving draft revisions',
  projectName: 'Writer', category: 'full_project', draft: 'A synthetic test of a draft editor.', fingerprint: 'revision',
  facts: [
    { entity_id: 'goal', eventId: 'start', entity_type: 'approach', text: 'The editor initially kept one copy of each draft.',
      at: '2026-01-01', status: 'confirmed', detail: '', conversationIds: [] },
    { entity_id: 'fail', eventId: 'fail', entity_type: 'outcome', text: 'The fixture failed: two edits overwrote a revision.',
      at: '2026-01-02', status: 'confirmed', detail: '', conversationIds: [], outcome: 'failure' },
    { entity_id: 'change', eventId: 'change', entity_type: 'approach', text: 'Keep a separate copy of each revision.',
      at: '2026-01-03', status: 'confirmed', detail: '', conversationIds: [] },
    { entity_id: 'pass', eventId: 'pass', entity_type: 'outcome', text: 'The synthetic fixture passed and both revisions survived.',
      at: '2026-01-04', status: 'confirmed', detail: '', conversationIds: [], outcome: 'success' },
    { entity_id: 'learning', eventId: 'learning', entity_type: 'learning', text: 'Recovery depends on keeping prior revisions.',
      at: '2026-01-05', status: 'confirmed', detail: '', conversationIds: [] },
  ],
};

function asset(id: string, props: Partial<MediaAsset> = {}): MediaAsset {
  return { id, label: id, kind: 'still', mime: 'image/png', seconds: 0, bytes: 10, checksum: id, origin: 'sample',
    review: 'approved', expiresAt: null, recordedAt: '2026-01-03', ...props };
}
const failure = asset('failure', { eventId: 'fail', relation: 'proof' });
const intro = asset('brief', { roles: ['context'] });
const code = asset('coding', { eventId: 'change', kind: 'clip', seconds: 9, roles: ['process'],
  visualCues: [{ id: 'editing', type: 'process', sourceTimeMs: 1500, phrases: ['revision'] }] });
const detail = asset('detail', { eventId: 'change', relation: 'proof' });
const webcam = asset('webcam', { kind: 'clip', seconds: 6, roles: ['atmosphere'] });

describe('creator storyboards', () => {
  it('preserves the initial scope in an edited narration line', () => {
    const evidence = 'Initially every edit was stored.';
    expect(safeSpoken('The first version stored every edit.', evidence)).toBe(true);
    expect(safeSpoken('The editor only keeps unique edits.', evidence)).toBe(false);
  });

  it('selects diverse approved evidence, clips and candid footage and includes the distinct learning', async () => {
    const assets = [failure, intro, code, detail, webcam, asset('private', { eventId: 'fail', relation: 'proof', review: 'candidate' }),
      asset('expired', { eventId: 'pass', relation: 'proof', expiresAt: '2000-01-01' })];
    const plan = await direct(fixture, assets, 'full_project', false);
    expect(plan.version).toBe(2);
    expect(plan.hook).toMatchObject({ sourceIds: ['fail'], visualCandidates: ['failure'] });
    expect(plan.beats.at(-1)).toMatchObject({ role: 'reflection', sourceId: 'learning' });
    expect(plan.beats.flatMap((beat) => beatShots(beat).map((shot) => shot.assetId))).toEqual(['failure', 'brief', 'detail', 'coding', 'webcam']);
    expect(plan.beats.find((beat) => beat.sourceId === 'change')?.shots).toContainEqual(expect.objectContaining({ sourceFromMs: 1500 }));
    expect(() => checkPlan(plan, fixture, assets)).not.toThrow();
  });

  it('normalizes source seconds for saved V1 plans and checks trim and focus geometry', () => {
    const beat: VideoBeat = { id: 'legacy', label: 'Before', line: fixture.facts[2]!.text, sourceId: 'change',
      assetId: 'coding', from: 1.5, to: 3.25, seconds: 5 };
    expect(beatShots(beat, [code], fixture.facts[2])).toMatchObject([{ sourceFromMs: 1500, sourceToMs: 3250 }]);
    const chosen = makeShot(code, fixture.facts[2]!, 6);
    expect(shotProblem({ ...chosen, sourceToMs: 9001 }, fixture.facts[2]!, [code])).toContain('outside');
    const invalidCrop = { ...code, focusRegions: [{ id: 'offscreen', type: 'code' as const, confidence: 0.9,
      rect: { x: 0.9, y: 0.2, width: 0.3, height: 0.5 } }] };
    expect(makeShot(invalidCrop, fixture.facts[2]!, 6).focusRegionId).toBeUndefined();
    expect(shotProblem({ ...chosen, focusRegionId: 'offscreen' }, fixture.facts[2]!, [invalidCrop])).toContain('unavailable');
    const old = { version: 1 as const, title: fixture.title, id: 'old', draftId: fixture.draftId, preset: 'full_project' as const,
      language: fixture.language, sample: true, beats: [beat] };
    expect(() => checkPlan(old, fixture, [code])).not.toThrow();
  });
});

const picture = (id: string, transitionIn: RenderVisual['shot']['transitionIn'] = 'hard_cut'): RenderVisual => ({
  shot: { assetId: id, role: 'context', layout: 'screenshot_montage', sourceFromMs: 0, sourceToMs: 0, transitionIn },
  media: { kind: 'still', bytes: new Uint8Array(), mime: 'image/png' },
});
const outcome: RenderVisual = {
  shot: { assetId: 'result', role: 'success', layout: 'focused_screen', sourceFromMs: 2000, sourceToMs: 10000 },
  media: { kind: 'clip', bytes: new Uint8Array(), mime: 'video/mp4' },
  reveal: { at: 6.2, phrases: ['4 writes'], outcome: 'success' },
};
function beat(id: string): VideoBeat {
  return { id, sourceId: id, label: 'Scene', line: 'There were four writes.', assetId: null, from: 0, to: 0, seconds: 6 };
}
const metricFact = { ...fixture.facts[3]!, entity_id: 'metric', entity_type: 'metric' as const,
  text: 'Ledger writes went from 6 to 4 in the same synthetic fixture.', outcome: undefined,
  metric: { name: 'Ledger writes', value: 4, unit: 'writes', conditions: 'Same synthetic fixture' } };

function renderInput(): StoryRender {
  return { title: 'Drafts', format: 'portrait_9_16', preview: true, sample: true, style: { ...defaultStoryStyle }, shots: [
    { beat: beat('intro'), visuals: [picture('a'), picture('b', 'camera_click')], metrics: [] },
    { beat: { ...beat('outcome'), line: 'From six to four writes.' }, visuals: [outcome], metrics: metricsFor(metricFact) },
  ], audio: { bytes: new Uint8Array(), frames: [150, 105], speechEnds: [4.7, 3.1], words: [
    { text: 'four', start: 1, end: 1.2 }, { text: 'writes', start: 1.2, end: 1.6 },
    { text: 'from', start: 5.3, end: 5.5 }, { text: 'six', start: 5.5, end: 5.7 }, { text: 'to', start: 6.0, end: 6.1 },
    { text: 'four', start: 6.3, end: 6.6 }, { text: 'writes.', start: 6.6, end: 6.9 },
  ] } };
}

describe('creator timeline', () => {
  it('keeps multiple shots and shutter audio on actual cut frames while seeking source cues within the matching beat', () => {
    const edit = renderInput();
    const cut = compileTimeline(edit);
    expect(cut.frames).toBe(255);
    expect(cut.beats[0]!.scenes.map((scene) => [scene.from, scene.to])).toEqual([[0, 75], [75, 150]]);
    expect(cut.effects).toEqual([{ time: 2.5, gain: 0.12, flash: true }]);
    const result = cut.beats[1]!.scenes[0]!;
    expect(result.cue?.frame).toBe(39);
    expect(sourceTime(result, 39)).toBeCloseTo(6.2);
    expect(cut.diagnostics.beats[1]?.shots[0]).toMatchObject({ sourceCueMs: 6200, spokenCue: 6.3 });
    expect([...captionCueBreaks(cut.beats[1]!.words, [39])]).toEqual([3]);
    expect(cut.beats[1]?.metrics.map((row) => row.metric.label)).toEqual(['Before · 6 writes', 'After · 4 writes']);
    expect(cut.syncedReveals).toBe(3);
    const original = new Float32Array(255 * 1600);
    const mixed = original.slice();
    mixShutter(mixed, cut.effects);
    expect(mixed.slice(0, 120000)).toEqual(original.slice(0, 120000));
    expect(mixed.slice(120001, 124000).some((sample) => sample !== 0)).toBe(true);
  });

  it('holds verified results with no alignment and respects the reduced-motion or disabled effect settings', () => {
    const edit = renderInput();
    delete edit.audio?.words;
    edit.style.reducedMotion = true;
    const cut = compileTimeline(edit);
    expect(cut.effects[0]).toMatchObject({ flash: false });
    expect(cut.syncedReveals).toBe(0);
    expect(sourceTime(cut.beats[1]!.scenes[0]!, 0)).toBeCloseTo(6.2);
    expect(sourceTime(cut.beats[1]!.scenes[0]!, 80)).toBeCloseTo(6.2);
    expect(cut.diagnostics.warnings[0]).toContain('held the verified result frame');
    edit.style.effects = false;
    expect(compileTimeline(edit).effects).toEqual([]);
  });

  it('shows a verified completed state at the first matching outcome phrase', () => {
    const edit = renderInput();
    edit.audio!.words!.splice(2, 0, { text: 'passed', start: 5.2, end: 5.3 });
    edit.shots[1]!.beat.line = 'Passed. From six to four writes.';
    edit.shots[1]!.visuals = [{ ...outcome, reveal: { ...outcome.reveal!, phrases: ['4 writes', 'passed'] } }];
    const cut = compileTimeline(edit);
    expect(cut.diagnostics.beats[1]?.shots[0]?.spokenCue).toBeCloseTo(5.2, 1);
  });

  it('keeps evidence in a short beat, and falls back to captions when a result clip has no verified cue', () => {
    const edit = renderInput();
    edit.audio!.frames[1] = 24;
    edit.shots[1]!.visuals = [picture('unneeded'), outcome];
    expect(compileTimeline(edit).beats[1]?.scenes[0]?.visual?.shot.assetId).toBe('result');
    edit.shots[1]!.visuals = [{ ...outcome, reveal: undefined }];
    expect(compileTimeline(edit).beats[1]?.scenes[0]?.visual).toBeUndefined();
  });

  it('carries the verified payoff frame into an unillustrated reflection in either format', () => {
    const edit = renderInput();
    edit.shots[1]!.beat.role = 'payoff';
    edit.shots.push({ beat: { ...beat('lesson'), role: 'reflection', line: 'Keep prior revisions for recovery.' }, visuals: [], metrics: [] });
    edit.audio!.frames.push(80);
    edit.audio!.speechEnds.push(2.2);
    for (const format of ['portrait_9_16', 'landscape_16_9'] as const) {
      const cut = compileTimeline({ ...edit, format });
      const closing = cut.beats[2]!.scenes[0]!;
      expect(cut.diagnostics.format).toBe(format);
      expect(closing).toMatchObject({ hold: 'reflection', visual: { shot: { assetId: 'result' } } });
      expect(sourceTime(closing, 79)).toBeCloseTo(6.2);
      expect(cut.frames).toBe(335);
    }
  });
});

describe('landscape composition', () => {
  it('expands around evidence near a frame edge and falls back to the full source for invalid focus', () => {
    const bounds = { x: 64, y: 128, width: 1792, height: 750 };
    const focus = { x: 0.73, y: 0.68, width: 0.2, height: 0.31 };
    const crop = landscapeCrop(1920, 1080, bounds, focus);
    expect(crop.x).toBeGreaterThanOrEqual(0);
    expect(crop.y).toBeGreaterThanOrEqual(0);
    expect(crop.x + crop.width).toBeLessThanOrEqual(1920);
    expect(crop.y + crop.height).toBeLessThanOrEqual(1080);
    expect(crop.x).toBeLessThan(focus.x * 1920);
    expect(crop.y + crop.height).toBeGreaterThan((focus.y + focus.height) * 1080);
    expect(landscapeCrop(1920, 1080, bounds, { ...focus, width: 0.5 })).toEqual({ x: 0, y: 0, width: 1920, height: 1080 });
  });

  it('keeps a saved payoff title out of the opening unless the title is grounded in the current hook', async () => {
    const plan = await direct(fixture, [], 'full_project', false);
    plan.opening!.displayTitle = 'Both revisions survived';
    expect(openingForPlan(plan).displayTitle).toBe('Writer');
    plan.opening = { ...plan.opening!, hookSourceId: plan.beats[0]!.sourceId, displayTitle: 'Why was a revision overwritten?' };
    expect(openingForPlan(plan).displayTitle).toBe('Why was a revision overwritten?');
    plan.beats.reverse();
    expect(openingForPlan(plan).displayTitle).toBe('Writer');
  });
});
