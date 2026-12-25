import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Nudge } from '../../src/main/controller';
import { Preview } from '../../src/main/preview';
import { xLength } from '../../src/core/xlength';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

it('comes back pushier each time, then leaves the user alone until called', () => {
  const shown: Nudge[] = [];
  const p = new Preview(() => 'hinglish', (n) => shown.push(n));
  p.start();
  for (let i = 0; i < 6; i++) {
    vi.advanceTimersByTime(10_000);
    p.dismissed();
  }
  expect(shown.map((n) => n.level)).toEqual([0, 1, 2, 3]);
  p.summon();
  expect(shown.at(-1)!.level).toBe(0);
  p.posted();
  p.dismissed();
  vi.advanceTimersByTime(10_000);
  expect(shown).toHaveLength(5);
});

it('keeps every sample labelled and within the limit', () => {
  const { posts, sourceCommits } = new Preview(() => 'english', () => {}).drafts('@SarvamAI @SarvamForDevs #SarvamYearEndHackathon');
  for (const p of [posts.hinglish!, posts.english!]) {
    expect(p.x.startsWith('[sample]') && p.linkedin.startsWith('[sample]')).toBe(true);
    expect(xLength(p.x)).toBeLessThanOrEqual(280);
  }
  expect(sourceCommits).toHaveLength(1);
});
