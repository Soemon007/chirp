import { expect, it } from 'vitest';
import type { DeskState } from '../../src/video/desk-ipc';
import { steps } from '../../src/video/tour';

const state = (part: Partial<DeskState> = {}) => ({ sample: false, story: '', source: null, media: [], plan: null, preview: null, ...part }) as DeskState;

it('tells a new user where a video starts', () => {
  const all = steps(state());
  expect(all).toHaveLength(6);
  expect(all[1]!.body).toContain('Find project windows');
  expect(all[3]!.body).toContain('Make video');
  expect(all.every((step) => !step.done)).toBe(true);
});

it('ticks off what is already done', () => {
  const all = steps(state({ story: 'A post', source: 'Editor', preview: 'chirp-video://preview/1',
    media: [{ review: 'approved' }, { review: 'candidate' }] as DeskState['media'], plan: { beats: [{}, {}, {}] } as DeskState['plan'] }));
  expect(all.map((step) => step.done)).toEqual([undefined, 'Capture is on', '1 approved', '3 scenes ready', undefined, 'Preview ready']);
});
