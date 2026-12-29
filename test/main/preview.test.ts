import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Nudge, Question } from '../../src/main/controller';
import { Preview } from '../../src/main/preview';
import { xLength } from '../../src/core/xlength';
import type { DiaryEntry, Language } from '../../src/shared/types';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

function make(language: Language = 'hinglish') {
  const seen: string[] = [];
  const nudges: Nudge[] = [];
  const questions: Question[] = [];
  const p: Preview = new Preview({
    language: () => language, waiting: () => 0,
    nudge: (n) => { seen.push(`nudge ${n.level}`); nudges.push(n); },
    question: (q) => { seen.push(q.moment.kind); questions.push(q); },
    pushy: () => true, asleep: () => p.dismissed(),
  });
  return { p, seen, nudges, questions };
}

it('naps first, asks about three moments, then gets pushier until called', () => {
  const { p, seen } = make();
  p.moveIn();
  vi.advanceTimersByTime(9_000);
  expect(seen).toEqual([]);
  for (let i = 0; i < 9; i++) { vi.advanceTimersByTime(10_000); p.dismissed(); }
  expect(seen).toEqual(['struggle', 'reverted', 'results', 'nudge 0', 'nudge 1', 'nudge 2', 'nudge 3']);
  p.next();
  expect(seen.at(-1)).toBe('struggle');
  p.posted();
  p.dismissed();
  vi.advanceTimersByTime(10_000);
  expect(seen).toHaveLength(8);
});

it('speaks when the user comes to tell something', () => {
  const { p, questions } = make();
  p.tell();
  expect(questions[0]).toMatchObject({ moment: { kind: 'logged' }, speech: null });
  expect(questions[0]!.standIn).toEqual({ text: 'क्या हुआ? बोलो, diary में लिख दूँ।', lang: 'hi-IN' });
});

it('keeps every sample labelled and within the limit, and uses the user\'s own words', async () => {
  const { p, questions } = make('english');
  const brain = p.brain('@SarvamAI @SarvamForDevs #SarvamYearEndHackathon');
  const settle = async <T>(work: Promise<T>) => { await vi.advanceTimersByTimeAsync(5_000); return work; };
  const story = await settle(brain.draft(p.recentWork()));
  p.next();
  expect(questions[0]!.line).toBe('2 hours, one file. What broke?');
  const entry = (answer: string): DiaryEntry => ({ id: '1', at: '', kind: 'struggle', evidence: '', question: '', answer, commit: null, postedAt: null, clip: null });
  const sample = await settle(brain.transcribe());
  expect((await settle(brain.draft(p.recentWork(), [entry(sample)]))).posts).toEqual(story.posts);
  const own = await settle(brain.draft(p.recentWork(), [entry('I forgot to restart the server.')]));
  expect(own.posts.english!.x).toContain('I forgot to restart the server.');
  for (const { posts } of [story, own]) for (const post of [posts.hinglish!, posts.english!]) {
    expect(post.x.startsWith('[sample]') && post.linkedin.startsWith('[sample]')).toBe(true);
    expect(xLength(post.x)).toBeLessThanOrEqual(280);
  }
});
