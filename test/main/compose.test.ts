import { describe, expect, it } from 'vitest';
import { composeUrl, isAllowedUrl, MAX_URL, planOpen } from '../../src/main/compose';

const textOf = (url: string) => new URL(url).searchParams.get('text');

describe('composeUrl', () => {
  it('uses each platform\'s own link', () => {
    expect(composeUrl('x', 'hi')).toBe('https://x.com/intent/tweet?text=hi');
    expect(composeUrl('linkedin', 'hi')).toBe('https://www.linkedin.com/feed/?shareActive=true&text=hi');
  });

  it.each(['a\n\nb', '50% & more? #tag @SarvamAI + x=1', 'पॉप-अप काम कर रहा है', '🐦👩‍💻'])('round-trips %j', (text) => {
    for (const p of ['x', 'linkedin'] as const) expect(textOf(composeUrl(p, text))).toBe(text);
  });

  it('normalises Windows line endings', () => {
    expect(textOf(composeUrl('x', 'a\r\nb\rc'))).toBe('a\nb\nc');
  });

  it('replaces half an emoji instead of throwing', () => {
    expect(textOf(composeUrl('x', 'ok \ud83d'))).toBe('ok \ufffd');
    expect(textOf(composeUrl('x', '\udc26 ok'))).toBe('\ufffd ok');
  });

  it('does not let text add parameters', () => {
    expect([...new URL(composeUrl('linkedin', 'x&url=https://evil.test#y')).searchParams.keys()]).toEqual(['shareActive', 'text']);
  });
});

describe('planOpen', () => {
  it('drops the text when the link would be too long', () => {
    expect(planOpen('linkedin', 'a'.repeat(1900)).pasteNeeded).toBe(false);
    for (const p of ['x', 'linkedin'] as const) {
      const plan = planOpen(p, 'अ'.repeat(270));
      expect(plan.pasteNeeded).toBe(true);
      expect(plan.url.length).toBeLessThan(MAX_URL);
      expect(isAllowedUrl(plan.url)).toBe(true);
    }
  });
});

describe('isAllowedUrl', () => {
  it('accepts only the two hosts over https', () => {
    expect(isAllowedUrl(composeUrl('x', 'a'))).toBe(true);
    expect(isAllowedUrl(composeUrl('linkedin', 'a'))).toBe(true);
    for (const bad of ['http://x.com/', 'https://x.com.evil.test/', 'https://evil.test/x.com', 'https://a@x.com/', 'https://x.com:8443/', 'file:///c:/x.com', 'nope']) {
      expect(isAllowedUrl(bad), bad).toBe(false);
    }
  });
});
