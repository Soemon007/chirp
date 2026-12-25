import { lstat, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isSensitivePath } from '../core/redact';
import type { Moment } from '../shared/types';
import { fileAtHead, isNoisePath, recentChanges, type Change } from './git';

/** A longer pause than this between two saves was not spent on the file. */
const PAUSE_MS = 15 * 60_000;
const STRUGGLE_MIN = 45;
const STRUGGLE_SAVES = 6;
/** An undo smaller than this is a tweak, not an approach. */
const UNDO_LINES = 5;
/** Deleting a file counts as giving something up when it was this long. */
const DROPPED_LINES = 30;
const MAX_RESULTS_BYTES = 256 * 1024;

const RESULTS_NAME = /(^|[\W_])(results?|metrics?|scores?|evals?|evaluation|benchmarks?|leaderboard|accuracy)([\W_]|\d|$)/i;
const RESULTS_TYPE = /\.(jsonl?|csv|tsv|txt|log|md|ya?ml)$/i;
const LOCK_FILE = /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|bun\.lockb?|go\.sum|[^/]+\.lock)$/i;

/** By name: `results.json`, `eval_scores.csv`, or anything like that in a `metrics/` folder. */
export function isResultsPath(path: string): boolean {
  return RESULTS_TYPE.test(path) && RESULTS_NAME.test(path) && !isSensitivePath(path) && !isNoisePath(path) && !LOCK_FILE.test(path);
}

/** Active time per file, from the times it was saved. */
export class EditClock {
  private readonly files = new Map<string, { last: number; ms: number; saves: number }>();

  note(path: string, at: number) {
    const f = this.files.get(path);
    if (!f) {
      if (this.files.size > 2000) this.files.clear();
      this.files.set(path, { last: at, ms: 0, saves: 1 });
      return;
    }
    const gap = at - f.last;
    if (gap > 0 && gap <= PAUSE_MS) f.ms += gap;
    f.last = at;
    f.saves++;
  }

  spent(path: string): { minutes: number; saves: number } {
    const f = this.files.get(path);
    return { minutes: f ? f.ms / 60_000 : 0, saves: f?.saves ?? 0 };
  }

  forget(path: string) { this.files.delete(path); }
}

// ---- numbers in results files -------------------------------------------

type Numbers = Map<string, string>;

const METRIC = /acc|f1|auc|loss|score|precision|recall|bleu|rouge|\bwer\b|\bcer\b|error|latency|throughput|reward|perplexity|\bmap\b|iou|rmse|\bmae\b|\bmse\b|r2|speed|battery|memory|p\d\d\b|_ms\b|tokens?_per/i;
const COUNTER = /epoch|step|iter|seed|time|date|stamp|version|index|\bid\b|batch|count|^n_|total|num_/i;

/** The numbers in a results file by name, as they are written there. The last value wins. */
export function readNumbers(path: string, text: string): Numbers {
  const out: Numbers = new Map();
  const put = (key: string, value: string) => { if (out.size < 500) out.set(key, value); };
  const walk = (v: unknown, key: string, depth: number) => {
    if (typeof v === 'number' && Number.isFinite(v)) put(key || 'value', String(v));
    else if (Array.isArray(v)) { if (v.length && depth < 6) walk(v.at(-1), key, depth + 1); }
    else if (v && typeof v === 'object' && depth < 6) for (const [k, x] of Object.entries(v)) walk(x, key ? `${key}.${k}` : k, depth + 1);
  };
  if (/\.jsonl?$/i.test(path)) {
    const last = /l$/i.test(path) ? text.trim().split('\n').at(-1) ?? '' : text;
    try { walk(JSON.parse(last), '', 0); } catch { /* half written */ }
    return out;
  }
  if (/\.[ct]sv$/i.test(path)) {
    const rows = text.trim().split(/\r?\n/).map((l) => l.split(/\.tsv$/i.test(path) ? '\t' : ',').map((c) => c.trim().replace(/^"|"$/g, '')));
    const [head, last] = [rows[0], rows.at(-1)];
    if (head && last && rows.length > 1) head.forEach((name, i) => { if (name && /^-?\d+(\.\d+)?%?$/.test(last[i] ?? '')) put(name, last[i]!); });
    return out;
  }
  for (const m of text.matchAll(/([A-Za-z][\w@/-]*(?: [\w@/-]+){0,2})\**\s*[:=|]\s*\**(-?\d+(?:\.\d+)?%?)(?![\w.])/g)) put(m[1]!, m[2]!);
  return out;
}

const tidy = (value: string) => {
  const percent = value.endsWith('%');
  const n = Number(percent ? value.slice(0, -1) : value);
  return (Number.isInteger(n) ? String(n) : String(Number(n.toPrecision(4)))) + (percent ? '%' : '');
};

/** The number worth asking about: a known kind of metric first, then the one that moved most. */
export function biggestChange(before: Numbers, after: Numbers): { name: string; before: string; after: string } | undefined {
  let best: { name: string; before: string; after: string; rank: number } | undefined;
  for (const [key, raw] of after) {
    const old = before.get(key);
    const name = key.split('.').at(-1)!.replace(/[_-]+/g, ' ').trim();
    if (old === undefined || COUNTER.test(key.split('.').at(-1)!) || name.length > 30) continue;
    const [a, b] = [tidy(old), tidy(raw)];
    if (a === b) continue;
    const [x, y] = [parseFloat(a), parseFloat(b)];
    const moved = Math.abs(y - x) / Math.max(Math.abs(x), Math.abs(y), 1e-9);
    if (moved < 0.01) continue;
    const rank = (METRIC.test(key) ? 10 : 0) + moved;
    if (!best || rank > best.rank) best = { name, before: a, after: b, rank };
  }
  return best && { name: best.name, before: best.before, after: best.after };
}

// ---- undone work ----------------------------------------------------------

/** Is `fresh` putting a file back to an earlier state, or deleting something built recently? `log` is newest first and includes `fresh`. */
export function findUndone(log: Change[], fresh: number): Extract<Moment, { kind: 'reverted' }> | null {
  for (const [i, c] of log.slice(0, fresh).entries()) {
    const files = c.files.filter((f) => !isNoisePath(f.path) && !isSensitivePath(f.path) && !LOCK_FILE.test(f.path));
    for (const f of files.sort((a, b) => b.added + b.deleted - a.added - a.deleted)) {
      // The commit that moved the file away from the state it is in again.
      const undone = log.slice(i + 1).find((d) => d.files.some((g) => g.path === f.path && g.from === f.to && g.to !== f.to));
      if (!undone) continue;
      const big = f.to === null ? f.deleted >= DROPPED_LINES : f.added + f.deleted >= UNDO_LINES;
      if (big || /^revert\b/i.test(c.subject)) return { kind: 'reverted', file: f.path, abandoned: undone.subject, commit: c.shortHash };
    }
  }
  return null;
}

/** Notices the moments that only the developer can explain, from saves and commits. */
export class MomentSpotter {
  private readonly clock = new EditClock();
  /** Results as they were before the current run started writing. */
  private readonly known = new Map<string, { text: string; numbers: Numbers }>();
  private readonly settling = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly repoPath: string,
    private readonly onResults: (m: Moment) => void,
    /** A training run may rewrite its results every few seconds; ask once it is done. */
    private readonly settleMs = 60_000,
    private readonly now: () => number = Date.now,
  ) {}

  stop() {
    for (const t of this.settling.values()) clearTimeout(t);
    this.settling.clear();
  }

  saved(paths: string[]) {
    const at = this.now();
    for (const p of paths) {
      if (isSensitivePath(p) || LOCK_FILE.test(p)) continue;
      if (!isResultsPath(p)) { this.clock.note(p, at); continue; }
      clearTimeout(this.settling.get(p));
      this.settling.set(p, setTimeout(() => {
        this.settling.delete(p);
        void this.compare(p);
      }, this.settleMs));
    }
  }

  /** Call when the user has committed. `fresh` is how many commits are new. */
  async committed(since: string | null): Promise<Moment | null> {
    const log = await recentChanges(this.repoPath);
    const at = log.findIndex((c) => c.hash === since);
    const fresh = at < 0 ? Math.min(1, log.length) : at;
    if (fresh === 0) return null;

    let longest: Extract<Moment, { kind: 'struggle' }> | null = null;
    for (const c of log.slice(0, fresh)) for (const f of c.files) {
      const { minutes, saves } = this.clock.spent(f.path);
      if (minutes >= STRUGGLE_MIN && saves >= STRUGGLE_SAVES && minutes > (longest?.minutes ?? 0)) {
        longest = { kind: 'struggle', file: f.path, minutes, subject: c.subject, commit: c.shortHash };
      }
      this.clock.forget(f.path);
    }
    return findUndone(log, fresh) ?? longest;
  }

  private async compare(path: string) {
    try {
      const file = join(this.repoPath, path);
      const info = await lstat(file);
      if (!info.isFile() || info.size > MAX_RESULTS_BYTES) return;
      const text = await readFile(file, 'utf8');
      const before = this.known.get(path) ?? await this.committedVersion(path);
      const numbers = readNumbers(path, text);
      this.known.set(path, { text, numbers });
      if (before?.text === text) return;
      const metric = before && biggestChange(before.numbers, numbers);
      // Something to compare with but no number that moved: not news.
      if (before && !metric) return;
      this.onResults({ kind: 'results', file: path, ...(metric ? { metric } : {}) });
    } catch {
      // Gone again, or not readable.
    }
  }

  private async committedVersion(path: string) {
    const text = await fileAtHead(this.repoPath, path);
    return text === null ? null : { text, numbers: readNumbers(path, text) };
  }
}
