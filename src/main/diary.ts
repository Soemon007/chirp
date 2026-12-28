import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Clip, DiaryEntry } from '../shared/types';

export type DiaryInput = Pick<DiaryEntry, 'kind' | 'evidence' | 'question' | 'answer' | 'commit'> & { clip?: Clip | null };
export interface DiaryAccess {
  all(): DiaryEntry[];
  waiting(): DiaryEntry[];
  add(entry: DiaryInput, questionId?: string): void;
  forget(id: string): void;
  posted(ids: string[]): void;
}

export function diaryEntry(entry: DiaryInput): DiaryEntry {
  return { ...entry, clip: entry.clip ?? null, id: randomUUID(), at: new Date().toISOString(), postedAt: null };
}

const text = (v: unknown): v is string => typeof v === 'string';

function parseClip(raw: unknown): Clip | null {
  const c = raw as Partial<Clip> | null | undefined;
  return c && text(c.file) && text(c.poster) && typeof c.seconds === 'number' ? { file: c.file, poster: c.poster, seconds: c.seconds } : null;
}

function parse(raw: unknown): DiaryEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((e) => (e && text(e.id) && text(e.at) && text(e.answer) && (e.answer.trim() || parseClip(e.clip)) ? [{
    id: e.id, at: e.at, answer: e.answer,
    kind: ['struggle', 'reverted', 'results'].includes(e.kind) ? e.kind : 'logged',
    evidence: text(e.evidence) ? e.evidence : '', question: text(e.question) ? e.question : '',
    commit: text(e.commit) ? e.commit : null, postedAt: text(e.postedAt) ? e.postedAt : null, clip: parseClip(e.clip),
  }] : []));
}

/** What the user said while building one project. Kept with Chirp's own data, never inside the project, so it cannot end up in Git. */
export class Diary implements DiaryAccess {
  private entries: DiaryEntry[] = [];

  /** Without a file it only lasts until the app quits. */
  constructor(private readonly file: string | null = null) {
    if (!file) return;
    try {
      this.entries = parse(JSON.parse(readFileSync(file, 'utf8')));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return;
      // Damaged: keep the original out of the way of the next save.
      try { renameSync(file, `${file}.damaged-${Date.now()}`); } catch { /* unreadable; nothing more to do */ }
    }
  }

  static fileFor(dataDir: string, folder: string): string {
    return join(dataDir, 'diary', `${createHash('sha256').update(folder).digest('hex').slice(0, 24)}.json`);
  }

  /** Oldest first. */
  all(): DiaryEntry[] { return this.entries.map((e) => ({ ...e })); }

  /** The answers no post has been made from yet. */
  waiting(): DiaryEntry[] { return this.all().filter((e) => e.answer.trim() && !e.postedAt); }

  add(e: DiaryInput) {
    this.entries.push(diaryEntry(e));
    this.save();
  }

  forget(id: string) {
    this.entries = this.entries.filter((e) => e.id !== id);
    this.save();
  }

  posted(ids: string[]) {
    const at = new Date().toISOString();
    for (const e of this.entries) if (ids.includes(e.id)) e.postedAt ??= at;
    this.save();
  }

  /** Throws when it cannot be written: the user must not believe that something is safe when it isn't. */
  private save() {
    if (!this.file) return;
    mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 });
    writeFileSync(`${this.file}.tmp`, JSON.stringify(this.entries, null, 2), { mode: 0o600 });
    renameSync(`${this.file}.tmp`, this.file);
  }
}
