import { describe, expect, it } from 'vitest';
import { alignmentClips, clipTime, compactSpeech, pcmWav, revealFrame, storySamplesPerFrame } from '../../src/video/pacing';
import { planProsody } from '../../src/video/narration';

describe('creator timing', () => {
  it('keeps speech, removes long gaps, and remaps speech timestamps', () => {
    const samples = new Float32Array(2400);
    samples.fill(0.2, 300, 600);
    samples.fill(-0.2, 1600, 1900);
    const trimmed = compactSpeech(samples, 1000);
    expect(trimmed.audio.length).toBe(740);
    expect(trimmed.time(0.3)).toBeCloseTo(0.035);
    expect(trimmed.time(1.6)).toBeCloseTo(0.405);
    expect(trimmed.audio[450]).toBeCloseTo(-0.2);
    expect(() => compactSpeech(new Float32Array(100), 1000)).toThrow('no audible speech');
  });

  it('lands the source marker on the first frame at or after a unique spoken cue', () => {
    const words = [{ text: 'it', start: 0.17, end: 0.26 }, { text: 'passed!', start: 0.41, end: 0.67 }];
    const frame = revealFrame(['passed'], words, 30, 0.9)!;
    expect(frame).toBe(13);
    expect(clipTime(frame - 1, 30, 4, { frame, at: 2 })).toBeLessThan(2);
    expect(clipTime(frame, 30, 4, { frame, at: 2 })).toBe(2);
    expect(clipTime(frame, 30, 0.5, { frame, at: 2 })).toBe(0.5);
    expect(revealFrame(['passed'], [...words, { text: 'passed', start: 0.7, end: 0.85 }], 30, 0.9)).toBeUndefined();
    expect(revealFrame(['failed'], words, 30, 0.9)).toBeUndefined();
  });

  it('keeps the lead-in moving, pauses before a marked clause, and slows the payoff', () => {
    const beat = { id: 'pass', sourceId: 'evidence', assetId: null, label: 'Retest', from: 0, to: 0, seconds: 5,
      line: 'The same test ran again, and this time it passed.' };
    const plan = planProsody(beat, 'reveal', 'high', false, 'and this time it passed.');
    expect(plan.clauses).toEqual([
      { text: 'The same test ran again', pace: 1.42, pauseAfterMs: 185 },
      { text: 'and this time it passed.', pace: 1.32, pauseAfterMs: 280 },
    ]);
    expect(planProsody(beat, 'reveal', 'high', true, 'passed.').clauses).toHaveLength(1);
    expect(planProsody(beat, 'general', 'normal', false).clauses[0]!.pauseAfterMs).toBe(110);
  });

  it('submits final audio together under the REST limit and splits longer mixes at beat boundaries', () => {
    const counts = [450, 450, 30];
    const wav = pcmWav(new Int16Array(930 * storySamplesPerFrame));
    expect(alignmentClips(wav, counts).map((clip) => [clip.offset, clip.bytes.length])).toEqual([
      [0, 44 + 450 * storySamplesPerFrame * 2], [15, 44 + 480 * storySamplesPerFrame * 2],
    ]);
    const short = pcmWav(new Int16Array(30 * storySamplesPerFrame));
    expect(alignmentClips(short, [30])[0]!.bytes).toBe(short);
  });
});
