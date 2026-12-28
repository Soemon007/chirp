import { describe, expect, it, vi } from 'vitest';
import { checkPlan, direct, eligibleShot } from '../../src/video/director';
import { writeNarration } from '../../src/video/narration';
import type { MediaAsset, VideoSource } from '../../src/video/types';

const source: VideoSource = {
  projectId: 'project', planId: 'plan', draftId: 'revision', language: 'english', title: 'A repeatable test', category: 'build_update',
  draft: 'The refresh test passed after the change.', fingerprint: 'verified',
  facts: [
    { entity_type: 'outcome', entity_id: 'fail', eventId: 'first', text: 'The refresh test failed.', detail: '',
      status: 'confirmed', at: '2026-12-01', conversationIds: [], outcome: 'failure' },
    { entity_type: 'outcome', entity_id: 'pass', eventId: 'second', text: 'The same refresh test passed.', detail: '',
      status: 'confirmed', at: '2026-12-02', conversationIds: [], outcome: 'success' },
  ],
};

const clip = (id: string, eventId: string, review: MediaAsset['review'] = 'approved'): MediaAsset => ({
  id, eventId, review, kind: 'clip', label: id, mime: 'video/mp4', seconds: 5, bytes: 2000, recordedAt: '2026-12-01',
  origin: 'capture', checksum: id, expiresAt: null, relation: 'proof',
});

describe('video direction', () => {
  it('keeps a matching fail-to-pass sequence if the trained director suggests an unknown or unrelated shot', async () => {
    const materials = [clip('first proof', 'first'), clip('second proof', 'second'), clip('unreviewed', 'second', 'candidate')];
    const chat = vi.fn().mockResolvedValue(JSON.stringify({ E1: 'M2', E2: 'M9' }));
    const plan = await direct(source, materials, 'build_update', false, chat);
    expect(chat).toHaveBeenCalledTimes(2);
    expect(plan.director).toBe('local');
    expect(plan.beats.map((beat) => [beat.sourceId, beat.assetId])).toEqual([['fail', 'first proof'], ['pass', 'second proof']]);
    expect(plan.beats.map((beat) => beat.line)).toEqual(source.facts.map((fact) => fact.text));
    expect(() => checkPlan(plan, source, materials)).not.toThrow();
    expect(() => checkPlan(plan, source, materials.slice(0, 1))).toThrow('unavailable');
    expect(() => checkPlan(plan, { ...source, draftId: 'new revision' }, materials)).toThrow('new storyboard');
  });

  it('requires a validated model storyboard when running the live Director test', async () => {
    const materials = [clip('first proof', 'first'), clip('second proof', 'second')];
    const chat = vi.fn().mockResolvedValue(JSON.stringify({ E1: 'M1', E2: 'M2' }));
    const plan = await direct(source, materials, 'full_project', true, chat, undefined, true);
    expect(plan.director).toBe('sarvam-105b');
    expect(plan.beats.map(({ assetId }) => assetId)).toEqual(['first proof', 'second proof']);
    await expect(direct(source, materials, 'full_project', true, undefined, undefined, true)).rejects.toThrow('Sarvam 105B');
  });

  it('allows an explicitly labeled later demo without treating it as proof of an earlier event', () => {
    const later = { ...clip('demo', 'second'), relation: 'later_demo' as const };
    expect(eligibleShot(later, source.facts[0]!)).toBe(true);
    expect(eligibleShot(clip('unrelated proof', 'second'), source.facts[0]!)).toBe(false);
    expect(eligibleShot({ ...later, expiresAt: '2026-01-01' }, source.facts[0]!)).toBe(false);
  });

  it('uses an evidence card and the category’s delivery on a different project without approved footage', async () => {
    const evidence = { ...source.facts[0]!, entity_id: 'checkpoint', entity_type: 'approach' as const, outcome: undefined,
      text: 'The indexer uses Git commits as checkpoints.' };
    const project: VideoSource = { ...source, projectId: 'indexer', title: 'Indexer', category: 'technical_deep_dive', facts: [evidence] };
    const materials = [clip('unrelated working footage', 'other'), clip('candidate', evidence.eventId, 'candidate')];
    const plan = await direct(project, materials, 'build_update', false);
    const chat = vi.fn().mockResolvedValueOnce('{"B1":"Here’s the architecture choice. Git commits mark the checkpoints."}')
      .mockResolvedValueOnce('{"supported":true}');
    const narrated = await writeNarration(plan, project, materials, chat);
    expect(narrated.beats[0]).toMatchObject({ assetId: null, line: evidence.text, delivery: 'explaining',
      spoken: 'Here’s the architecture choice. Git commits mark the checkpoints.' });
    expect(chat.mock.calls[0]![0].user).not.toMatch(/Tidepool|84 ms|42 ms/);
    expect(() => checkPlan(narrated, project, materials)).not.toThrow();
  });

  it('keeps the evidence wording if generated narration invents data or fails verification', async () => {
    const plan = await direct(source, [], 'build_update', false);
    const invalid = vi.fn().mockResolvedValue('{"B1":"The test was 42 times slower.","B2":"It passed."}');
    expect((await writeNarration(plan, source, [], invalid)).beats.every((beat) => !beat.spoken)).toBe(true);
    expect(invalid).toHaveBeenCalledTimes(2);
    const rejected = vi.fn().mockResolvedValueOnce('{"B1":"The test failed immediately.","B2":"The same test passed."}')
      .mockResolvedValueOnce('{"supported":false}');
    expect((await writeNarration(plan, source, [], rejected)).beats.every((beat) => !beat.spoken)).toBe(true);
  });
});
