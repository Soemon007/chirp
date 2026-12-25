import { describe, expect, it } from 'vitest';
import { trimToX, xLength } from '../../src/core/xlength';

describe('xLength', () => {
  it.each([
    ['', 0], ['hello', 5], ['नमस्ते', 6], ['日本', 4], ['👍', 2], ['👨‍👩‍👧‍👦', 2], ['👍🏽 ok', 5], ['🇮🇳', 2], ['1️⃣', 2], ['“hi”', 4], ['…', 2],
    ['cafe\u0301', 4], ['see https://example.com/a/very/long/path/that/goes/on', 27], ['https://a.co.', 24], ['try chirp.dev', 27], ['src/main.ts e.g. v1.2', 21],
  ])('%s is %i', (text, n) => expect(xLength(text)).toBe(n));
});

describe('trimToX', () => {
  it('leaves short text alone', () => expect(trimToX(' hi ', 10)).toBe('hi'));
  it('prefers a sentence end', () => expect(trimToX('First one here. Second one here.', 20)).toBe('First one here.'));
  it('falls back to a word, then to a hard cut', () => {
    expect(trimToX('alpha beta gamma delta', 14)).toBe('alpha beta…');
    expect(trimToX('x'.repeat(50), 10)).toBe(`${'x'.repeat(8)}…`);
  });
});
