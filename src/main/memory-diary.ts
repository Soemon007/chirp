import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DiaryEntry } from '../shared/types';
import type { MemoryStore } from '../memory/store';
import { Diary, diaryEntry, type DiaryAccess, type DiaryInput } from './diary';

export class MemoryDiary implements DiaryAccess {
  constructor(
    private readonly store: MemoryStore,
    private readonly project: string,
    private readonly posters: string,
    private readonly sources: string[],
    private readonly changed: () => void,
  ) {}

  import(source: string, entries: DiaryEntry[]) {
    if (this.store.diaryImported(this.project, source)) return;
    this.store.importDiary(this.project, source, entries.map((entry) => this.withoutPoster(entry, true)));
  }

  private posterPath(id: string) {
    return join(this.posters, createHash('sha256').update(this.project + '/' + id).digest('hex') + '.txt');
  }

  private withoutPoster(entry: DiaryEntry, legacy = false): DiaryEntry {
    if (!entry.clip?.poster || (legacy && this.store.hasDiaryEntry(entry.id))) return entry;
    mkdirSync(this.posters, { recursive: true, mode: 0o700 });
    writeFileSync(this.posterPath(entry.id), entry.clip.poster, { mode: 0o600 });
    return { ...entry, clip: { ...entry.clip, poster: '' } };
  }

  all() {
    return this.store.diary(this.project).map((entry) => {
      if (!entry.clip || entry.clip.poster) return entry;
      try {
        return { ...entry, clip: { ...entry.clip, poster: readFileSync(this.posterPath(entry.id), 'utf8') } };
      } catch { return entry; }
    });
  }

  waiting() { return this.all().filter((entry) => entry.answer.trim() && !entry.postedAt); }

  add(input: DiaryInput, questionId?: string) {
    const entry = diaryEntry(input);
    try {
      this.store.saveDiary(this.project, this.withoutPoster(entry), questionId ?? null,
        !!entry.answer.trim() && this.store.state(this.project).enabled);
    } catch (error) {
      if (entry.clip?.poster) rmSync(this.posterPath(entry.id), { force: true });
      throw error;
    }
    if (entry.answer.trim()) this.changed();
  }

  forget(id: string) {
    for (const file of this.sources) {
      const legacy = new Diary(file);
      if (legacy.all().some((entry) => entry.id === id)) legacy.forget(id);
    }
    this.store.forget(this.project, id);
    rmSync(this.posterPath(id), { force: true });
  }

  posted(ids: string[]) { this.store.posted(this.project, ids); }
}
