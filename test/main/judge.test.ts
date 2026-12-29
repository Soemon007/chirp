import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { JudgeDemo } from '../../src/main/judge';
import { DEMO_STAGES } from '../../src/shared/demo';
import { parseAction } from '../../src/main/actions';
import { xLength } from '../../src/core/xlength';
import { DEFAULTS } from '../../src/shared/prefs';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });
const settle = async <T>(work: Promise<T>) => { await vi.advanceTimersByTimeAsync(5_000); return work; };

it('says on each day what Chirp says at such a moment', () => {
  const demo = new JudgeDemo('hinglish', '');
  expect(demo.play()).toBeNull();
  const said = DEMO_STAGES.map((id) => {
    demo.enter(id);
    const next = demo.play()!;
    return 'question' in next ? next.question.line : next.nudge.line;
  });
  expect(said).toEqual([
    '"Show tide times for one harbour" ho gaya! Post kar dein?',
    '2 ghante, ek file. Kya toot gaya tha?',
    'Battery per hour 9% se 2%. Kya badla?',
    '14 commits, zero posts. Main penguin hoon, PR team nahi. Post kar do!',
  ]);
  expect(demo.view().stages.every((s) => s.seen)).toBe(true);
});

it('begins every day with what was said before it, in whichever order they are opened', () => {
  const demo = new JudgeDemo('english', '');
  demo.enter('ready');
  expect(demo.diary.all().map((e) => e.evidence)).toEqual(['alerts.ts, 2 h 14 min', 'battery.json']);
  demo.enter('started');
  expect(demo.diary.all()).toEqual([]);
  expect(demo.label).toBe('Day 1 · Just started');
  demo.leave();
  expect(demo.label).toBeNull();
});

it('marks every post as a sample, fits X, and uses the visitor\'s own words', async () => {
  for (const language of ['hinglish', 'english'] as const) {
    const demo = new JudgeDemo(language, DEFAULTS.suffix);
    for (const id of DEMO_STAGES) {
      const stage = demo.enter(id);
      const { posts, sourceCommits } = await settle(demo.brain.draft(demo.recentWork(), demo.diary.waiting()));
      expect(sourceCommits).toEqual([stage.commits[0]!.shortHash]);
      for (const post of [posts.hinglish!, posts.english!]) {
        expect(post.x.startsWith('[sample]') && post.linkedin.startsWith('[sample]')).toBe(true);
        expect(xLength(post.x)).toBeLessThanOrEqual(280);
      }
    }
    demo.enter('stuck');
    expect(await settle(demo.brain.transcribe())).toMatch(/late/);
    demo.diary.add({ kind: 'struggle', evidence: '', question: '', answer: 'I forgot to restart the server.', commit: null });
    expect((await settle(demo.brain.draft(demo.recentWork(), demo.diary.waiting()))).posts.english!.x).toContain('I forgot to restart the server.');
  }
});

it('lets only known days across from the page', () => {
  expect(parseAction({ type: 'demo-stage', id: 'stuck' })).toEqual({ type: 'demo-stage', id: 'stuck' });
  expect(parseAction({ type: 'demo-stage', id: '__proto__' })).toBeNull();
  expect(parseAction({ type: 'demo', language: 'klingon' })).toEqual({ type: 'demo' });
});
