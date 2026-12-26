import { describe, expect, it } from 'vitest';
import { captions, plan } from '../../src/core/story';
import type { DiaryEntry } from '../../src/shared/types';

const entry = (n: number, e: Partial<DiaryEntry> = {}): DiaryEntry => ({
  id: String(n), at: `2026-12-25T1${n}:00:00Z`, kind: 'struggle', evidence: 'alerts.ts, 2 h', question: '2 ghante, ek file?', answer: `Answer ${n}.`,
  commit: null, postedAt: null, clip: { file: `/${n}.mp4`, poster: '', seconds: 30 }, ...e,
});

describe('captions', () => {
  it('only cuts the words, never changes them', () => {
    const text = 'Alert ek ghanta late aa raha tha. Do ghante baad dikha ki app phone ka timezone le rahi thi, harbour ka nahi.';
    expect(captions(text).join(' ')).toBe(text);
    expect(captions(text)).toHaveLength(2);
  });
  it('does not take v1.2 or a file name for the end of a sentence', () => {
    expect(captions('Went back to v1.2 of tides.ts today')).toEqual(['Went back to v1.2 of tides.ts today']);
  });
  it('shows that something was left out', () => {
    const out = captions('word '.repeat(100));
    expect(out).toHaveLength(2);
    expect(out[1]!.endsWith('…')).toBe(true);
    expect(out.every((c) => c.length <= 89)).toBe(true);
  });
  it('copes with nothing and with one endless word', () => {
    expect(captions('  ')).toEqual([]);
    expect(captions('x'.repeat(300))).toHaveLength(2);
  });
});

describe('plan', () => {
  it('needs a clip', () => {
    expect(plan([], 'tidepool')).toBeNull();
    expect(plan([entry(1, { clip: null })], 'tidepool')).toBeNull();
  });
  it('opens with the question, ends on the last clip at normal speed, and keeps to about half a minute', () => {
    const { shots, used } = plan(Array.from({ length: 8 }, (_, i) => entry(i)), 'tidepool')!;
    expect(used).toHaveLength(5);
    expect(used.map((e) => e.id)).toEqual([...used.map((e) => e.id)].sort());
    expect(shots[0]).toMatchObject({ kind: 'hook', text: '2 ghante, ek file?' });
    expect(shots.at(-1)).toMatchObject({ kind: 'end', project: 'tidepool' });
    const payoff = shots.at(-2)!;
    expect(payoff.kind === 'work' && payoff.to - payoff.from).toBeCloseTo(payoff.seconds);
    const total = shots.reduce((n, s) => n + s.seconds, 0);
    expect(total).toBeGreaterThan(25);
    expect(total).toBeLessThan(35);
  });
  it('prefers moments the user said something about', () => {
    const many = Array.from({ length: 6 }, (_, i) => entry(i, { answer: '' }));
    expect(plan([entry(7, { kind: 'logged' }), ...many], 'x')!.used.map((e) => e.id)).toContain('7');
  });
  it('makes something of one short clip without words', () => {
    const { shots } = plan([entry(1, { kind: 'logged', question: '', answer: '', clip: { file: '/a.mp4', poster: '', seconds: 2 } })], 'tidepool')!;
    expect(shots.map((s) => s.kind)).toEqual(['hook', 'work', 'end']);
    expect(shots[0]).toMatchObject({ text: 'tidepool' });
  });
});
