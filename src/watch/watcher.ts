import { EventEmitter } from 'node:events';
import { realpathSync, watch, type FSWatcher } from 'node:fs';
import { lstat, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { Trigger } from '../shared/types';
import { isResultsPath } from './moments';
import { headHash, ignoredPaths, isNoisePath, reflog } from './git';

const DEBOUNCE_MS = 500;
const REARM_MS = 60_000;

export interface WatcherOptions {
  pollMs?: number;
  burstEdits?: number;
  burstQuietMs?: number;
}

/** Commits the user made here. Amends, merges, pulls, rebases, checkouts and resets are not shipping. */
const isShipping = (action: string): boolean => /^commit( \(initial\))?:/.test(action);

/** Emits 'activity' ({ trigger }), 'saved' (paths the user or their program wrote) and, once, 'error' when the folder is gone. */
export class ProjectWatcher extends EventEmitter<{ activity: [{ trigger: Trigger }]; saved: [string[]]; error: [Error] }> {
  private readonly pollMs: number;
  private readonly burstEdits: number;
  private readonly burstQuietMs: number;

  private running = false;
  private polling = false;
  private flushing = false;
  private head: string | null = null;
  /** The newest reflog entry already looked at. */
  private lastMove: string | null = null;
  private pollTimer?: NodeJS.Timeout;
  private hintTimer?: NodeJS.Timeout;
  private flushTimer?: NodeJS.Timeout;
  private quietTimer?: NodeJS.Timeout;

  private fsWatcher: FSWatcher | null = null;
  private lastArmed = 0;
  private edits = 0;
  private readonly lastEvent = new Map<string, number>();
  private readonly ignored = new Map<string, boolean>();
  private batch: string[] = [];

  constructor(private readonly repoPath: string, opts: WatcherOptions = {}) {
    super();
    this.pollMs = opts.pollMs ?? 3000;
    this.burstEdits = opts.burstEdits ?? 12;
    this.burstQuietMs = opts.burstQuietMs ?? 5 * 60_000;
  }

  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;
    this.lastMove = (await reflog(this.repoPath))[0]?.id ?? null;
    this.head = await headHash(this.repoPath);
    if (!this.running) return; // stopped while waiting
    this.armFsWatch();
    this.pollTimer = setInterval(() => void this.poll(), this.pollMs);
  }

  stop(): void {
    this.running = false;
    clearInterval(this.pollTimer);
    clearTimeout(this.hintTimer);
    this.hintTimer = undefined;
    this.resetBurst();
    this.lastEvent.clear();
    this.ignored.clear();
    this.fsWatcher?.close();
    this.fsWatcher = null;
  }

  // --- commits ---

  private async poll(): Promise<void> {
    if (!this.running || this.polling) return;
    this.polling = true;
    try {
      if (await this.folderGone()) {
        if (!this.running) return;
        this.stop();
        if (this.listenerCount('error') > 0) this.emit('error', new Error(`Folder not found: ${this.repoPath}`));
        return;
      }
      if (!this.fsWatcher && Date.now() - this.lastArmed > REARM_MS) this.armFsWatch();

      const head = await headHash(this.repoPath);
      // null here is git being briefly unavailable, not a new state.
      if (!this.running || head === null || head === this.head) return;
      const shipped = await this.shippedSinceLastMove();
      if (!this.running) return;
      this.head = head;
      // Files rewritten by a checkout or pull are not edits, and committed edits are already reported.
      this.resetBurst();
      if (shipped) this.emit('activity', { trigger: 'commit' });
    } finally {
      this.polling = false;
    }
  }

  private async folderGone(): Promise<boolean> {
    try {
      return !(await stat(this.repoPath)).isDirectory();
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      return code === 'ENOENT' || code === 'ENOTDIR';
    }
  }

  /** Looks at every HEAD move since the last poll, so a commit followed by a checkout still counts. */
  private async shippedSinceLastMove(): Promise<boolean> {
    const entries = await reflog(this.repoPath);
    if (entries.length === 0) return true; // reflog disabled: assume a commit
    const previous = this.lastMove;
    this.lastMove = entries[0]!.id;
    const seen = entries.findIndex((e) => e.id === previous);
    const fresh = seen >= 0 ? entries.slice(0, seen) : previous === null ? entries : entries.slice(0, 1);
    return fresh.some((e) => isShipping(e.action));
  }

  // --- edits ---

  private armFsWatch(): void {
    this.lastArmed = Date.now();
    try {
      // The native real path avoids a libuv crash on Windows 8.3 short names (C:\Users\LONGNA~1).
      const watcher = watch(realpathSync.native(this.repoPath), { recursive: true });
      this.fsWatcher = watcher;
      watcher.on('change', (_type, name) => name && this.onFile(name.toString().replaceAll('\\', '/')));
      watcher.on('error', () => {
        watcher.close();
        if (this.fsWatcher === watcher) this.fsWatcher = null; // polling goes on and re-arms later
      });
    } catch {
      this.fsWatcher = null;
    }
  }

  private onFile(path: string): void {
    if (!this.running) return;
    if (/^\.git(\/|$)/i.test(path)) {
      if (/^\.git\/(HEAD|logs\/HEAD)$/i.test(path)) {
        this.hintTimer ??= setTimeout(() => {
          this.hintTimer = undefined;
          void this.poll();
        }, 200);
      }
      return;
    }
    if (isNoisePath(`${path}/`) || /(~|\.sw[a-z]|\.tmp|\.crswap)$/i.test(path)) return;
    if (/(^|\/)\.gitignore$/.test(path)) this.ignored.clear();

    const now = Date.now();
    const previous = this.lastEvent.get(path);
    if (this.lastEvent.size > 5000) this.lastEvent.clear();
    this.lastEvent.set(path, now);
    if (previous !== undefined && now - previous < DEBOUNCE_MS) return;
    this.batch.push(path);
    this.scheduleFlush();
  }

  private scheduleFlush(): void {
    this.flushTimer ??= setTimeout(() => {
      this.flushTimer = undefined;
      void this.flush();
    }, DEBOUNCE_MS);
  }

  /** Counts the batch, leaving out folders, vanished temp files and git-ignored files. */
  private async flush(): Promise<void> {
    if (this.flushing) return this.scheduleFlush();
    this.flushing = true;
    try {
      const paths = this.batch;
      this.batch = [];
      const head = this.head;
      const isFile = await Promise.all(
        paths.map((p) => lstat(join(this.repoPath, p)).then((s) => s.isFile(), () => false)),
      );
      const files = paths.filter((_, i) => isFile[i]);
      const unknown = [...new Set(files.filter((p) => !this.ignored.has(p)))];
      const ignored = await ignoredPaths(this.repoPath, unknown);
      if (!this.running || head !== this.head) return; // HEAD moved: these came from git
      if (this.ignored.size > 5000) this.ignored.clear();
      if (ignored) for (const p of unknown) this.ignored.set(p, ignored.has(p));

      const own = files.filter((p) => !(ignored?.has(p) || this.ignored.get(p)));
      // Results are often kept out of Git, but they are still news.
      const saved = [...new Set([...own, ...files.filter(isResultsPath)])];
      if (saved.length > 0) this.emit('saved', saved);
      const counted = own.length;
      if (counted === 0) return;
      this.edits += counted;
      clearTimeout(this.quietTimer);
      this.quietTimer = setTimeout(() => {
        const enough = this.edits >= this.burstEdits;
        this.edits = 0;
        if (enough) this.emit('activity', { trigger: 'edit-burst' });
      }, this.burstQuietMs);
    } finally {
      this.flushing = false;
    }
  }

  private resetBurst(): void {
    clearTimeout(this.quietTimer);
    clearTimeout(this.flushTimer);
    this.flushTimer = undefined;
    this.edits = 0;
    this.batch = [];
  }
}
