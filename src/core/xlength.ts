/** Post length the way X counts it. No node imports: the renderer uses this too. */

const URL_WEIGHT = 23;
// X also links bare domains, so "chirp.dev" costs 23 as well.
const URL_RE =
  /https?:\/\/[^\s<>"]+|(?<![\w@.\/-])(?:[a-z0-9-]+\.)+(?:com|org|net|io|dev|ai|app|in|co|me|sh|md|xyz|tech|site|page|gg|so|to|ly)(?![\w.-]*\w)(?:\/[^\s<>"]*)?/gi;
const TRAILING_PUNCTUATION = /[.,!?;:'")\]}…]+$/;
const EMOJI = /\p{Emoji_Presentation}|\uFE0F|\u20E3/u;
const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' });

export function postUrls(text: string): string[] {
  return [...text.matchAll(URL_RE)].map((match) => match[0].replace(TRAILING_PUNCTUATION, ''));
}

/** twitter-text v3 weight ranges. */
function weight(cp: number): number {
  return cp <= 4351 || (cp >= 8192 && cp <= 8205) || (cp >= 8208 && cp <= 8223) || (cp >= 8242 && cp <= 8247) ? 1 : 2;
}

function plainLength(text: string): number {
  let n = 0;
  for (const { segment } of graphemes.segment(text)) {
    if (EMOJI.test(segment)) n += 2; // a whole emoji sequence counts once
    else for (const ch of segment) n += weight(ch.codePointAt(0)!);
  }
  return n;
}

export function xLength(text: string): number {
  const t = text.normalize('NFC');
  let n = 0;
  let last = 0;
  for (const m of t.matchAll(URL_RE)) {
    const url = m[0].replace(TRAILING_PUNCTUATION, '');
    n += plainLength(t.slice(last, m.index)) + URL_WEIGHT;
    last = m.index + url.length;
  }
  return n + plainLength(t.slice(last));
}

/** Cut to `limit` at a sentence end if that keeps at least half, else at a word, else mid-word. */
export function trimToX(text: string, limit: number): string {
  const t = text.trim();
  if (xLength(t) <= limit) return t;

  const longest = (cuts: number[], tail: string): string | null => {
    for (const i of cuts.reverse()) {
      const s = t.slice(0, i).trimEnd() + tail;
      if (xLength(s) <= limit) return s;
    }
    return null;
  };
  const sentence = longest([...t.matchAll(/[.!?।](?=\s)/g)].map((m) => m.index + 1), '');
  if (sentence && xLength(sentence) >= limit / 2) return sentence;
  const word = longest([...t.matchAll(/(?<=\S)\s/g)].map((m) => m.index), '…');
  if (word) return word.replace(/[,;:–—-]+…$/, '…');
  return longest([...graphemes.segment(t)].map((g) => g.index), '…') ?? '';
}
