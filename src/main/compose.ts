import type { Platform } from '../shared/types';

const BASE: Record<Platform, string> = {
  x: 'https://x.com/intent/tweet?text=',
  linkedin: 'https://www.linkedin.com/feed/?shareActive=true&text=',
};
const EMPTY: Record<Platform, string> = {
  x: 'https://x.com/intent/tweet',
  linkedin: 'https://www.linkedin.com/feed/?shareActive=true',
};
const HOSTS = new Set(['x.com', 'www.linkedin.com']);

/** Windows hands URLs to the browser through ShellExecute, which truncates or refuses past roughly this. */
export const MAX_URL = 2000;

export function composeUrl(platform: Platform, text: string): string {
  // A lone surrogate (half an emoji) makes encodeURIComponent throw.
  return BASE[platform] + encodeURIComponent(text.replace(/\r\n?/g, '\n').replace(/\p{Surrogate}/gu, '\ufffd'));
}

/** The URL to open, falling back to an empty compose box when the text will not fit in one. */
export function planOpen(platform: Platform, text: string): { url: string; pasteNeeded: boolean } {
  const url = composeUrl(platform, text);
  return url.length > MAX_URL ? { url: EMPTY[platform], pasteNeeded: true } : { url, pasteNeeded: false };
}

export function isAllowedUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && HOSTS.has(u.host) && !u.username && !u.password;
  } catch {
    return false;
  }
}
