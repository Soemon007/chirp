import type { DiaryEntry } from '../shared/types';

/** One shot of the short. `from` and `to` are seconds in the clip, `seconds` is how long the shot lasts. */
export type Shot =
  | { kind: 'hook'; clip: number; text: string; from: number; to: number; seconds: number }
  | { kind: 'work'; clip: number; captions: string[]; evidence: string; at: string; from: number; to: number; seconds: number }
  | { kind: 'end'; project: string; text: string; seconds: number };

export interface Story { shots: Shot[]; /** The entries it was cut from, in the order that `clip` counts. */ used: DiaryEntry[] }

const MOST = 5;
const HOOK_S = 2.8;
const WORK_S = 4.4;
/** The end of the last clip, at normal speed. */
const PAYOFF_S = 3.2;
const END_S = 2.4;
const CAPTION = 88;

const sentences = (text: string): string[] => text.replaceAll(/\s+/g, ' ').trim().split(/(?<=[.!?।]) /).filter(Boolean);

/** The user's own words in pieces that can be read in two seconds. Never reworded, only cut. */
export function captions(text: string, most = 2): string[] {
  const out: string[] = [];
  for (const sentence of sentences(text)) {
    let rest = sentence;
    while (rest) {
      let piece = rest;
      if (piece.length > CAPTION) {
        const space = piece.lastIndexOf(' ', CAPTION);
        piece = piece.slice(0, space > 20 ? space : CAPTION);
      }
      rest = rest.slice(piece.length).trim();
      const last = out.at(-1);
      if (last && last.length + piece.length < CAPTION) out[out.length - 1] = `${last} ${piece}`;
      else out.push(piece);
    }
  }
  if (out.length > most) {
    out.length = most;
    out[most - 1] = `${out[most - 1]!.replace(/[\s.,;:!?।]+$/, '')}…`;
  }
  return out;
}

const worth = (e: DiaryEntry) => (e.answer.trim() ? 4 : 0) + (e.kind === 'logged' ? 1 : 2);

/** Picks the moments with the most to tell and puts them in the order they happened. Null without any clip. */
export function plan(entries: DiaryEntry[], project: string): Story | null {
  const used = entries.filter((e) => e.clip && e.clip.seconds >= 1)
    .map((e, i) => ({ e, i })).sort((a, b) => worth(b.e) - worth(a.e) || b.i - a.i).slice(0, MOST)
    .sort((a, b) => a.i - b.i).map(({ e }) => e);
  if (!used.length) return null;

  const best = used.reduce((a, b) => (worth(b) > worth(a) ? b : a));
  const line = best.kind === 'logged' ? captions(best.answer, 1)[0] : best.question;
  const length = (i: number) => used[i]!.clip!.seconds;
  const open = used.indexOf(best);
  const shots: Shot[] = [{ kind: 'hook', clip: open, text: line || project, from: 0, to: length(open), seconds: HOOK_S }];

  used.forEach((e, i) => {
    const say = captions(e.answer);
    const shot = { kind: 'work' as const, clip: i, evidence: e.evidence, at: e.at };
    const last = i === used.length - 1 && length(i) > PAYOFF_S * 2;
    const end = last ? length(i) - PAYOFF_S : length(i);
    // A clip shorter than its shot is not slowed down.
    shots.push({ ...shot, captions: last ? say.slice(0, 1) : say, from: 0, to: end, seconds: Math.min(WORK_S, Math.max(1.5, end)) });
    if (last) shots.push({ ...shot, captions: say.slice(-1), from: end, to: length(i), seconds: PAYOFF_S });
  });
  shots.push({ kind: 'end', project, text: used.length === 1 ? '1 moment, as it happened' : `${used.length} moments, as they happened`, seconds: END_S });
  return { shots, used };
}
