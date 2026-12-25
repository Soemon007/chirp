import { EventEmitter } from 'node:events';
import { pushiness, type ActivityContext, type Brain, type Language, type Speech, type Tone, type Trigger } from '../shared/types';
import { collectContext, commitExists, countOwnCommits, headHash } from './git';
import { ProjectWatcher } from './watcher';

const DEFAULT_COOLDOWN_MS = 2 * 60 * 60_000;

export interface NudgeStore {
  lastNudgeAt: number | null;
  lastSeenHash: string | null;
  /** HEAD when the user last opened a post, or when Chirp began watching. */
  lastPostHash: string | null;
  /** Nudges since then. */
  asked: number;
}

export const EMPTY_STORE: NudgeStore = { lastNudgeAt: null, lastSeenHash: null, lastPostHash: null, asked: 0 };

export interface Nudge {
  ctx: ActivityContext;
  line: string;
  speech: Speech | null;
  /** How pushy the line is. */
  level: 0 | 1 | 2 | 3;
}

export interface NudgerOptions {
  repoPath: string;
  /** Read on every evaluation, so a new API key applies at once. */
  brain: () => Brain;
  /** Read on every evaluation. */
  language?: () => Language;
  cooldownMs?: number;
  store: { get(): NudgeStore; set(s: NudgeStore): void };
  now?: () => number;
  watcher?: Pick<ProjectWatcher, 'on' | 'off' | 'start' | 'stop'>;
}

const RANK: Record<Trigger, number> = { 'edit-burst': 0, commit: 1, forced: 2 };
const stronger = (a: Trigger | null, b: Trigger): Trigger => (a && RANK[a] > RANK[b] ? a : b);

/** Decides when to nudge. Emits 'nudge' and 'problem'. */
export class Nudger extends EventEmitter<{ nudge: [Nudge]; problem: [Error] }> {
  private readonly repoPath: string;
  private readonly cooldownMs: number;
  private readonly now: () => number;
  private readonly watcher: Pick<ProjectWatcher, 'on' | 'off' | 'start' | 'stop'>;

  private started = false;
  /** Bumped by stop(), so an evaluation in flight knows not to emit. */
  private session = 0;
  private current: Promise<void> | null = null;
  private queued: Trigger | null = null;
  /** Waiting for the cooldown to end. */
  private waiting: Trigger | null = null;
  private cooldownTimer?: NodeJS.Timeout;

  constructor(private readonly opts: NudgerOptions) {
    super();
    this.repoPath = opts.repoPath;
    this.cooldownMs = opts.cooldownMs ?? DEFAULT_COOLDOWN_MS;
    this.now = opts.now ?? Date.now;
    this.watcher = opts.watcher ?? new ProjectWatcher(opts.repoPath);
  }

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    const session = this.session;
    this.watcher.on('activity', this.onActivity);
    this.watcher.on('error', this.onProblem);
    try {
      const saved = this.opts.store.get();
      const known = saved.lastSeenHash !== null && (await commitExists(this.repoPath, saved.lastSeenHash));
      const head = known ? null : await headHash(this.repoPath);
      if (session !== this.session) return;
      // First start for this folder: old history is not news.
      const seen = known ? saved.lastSeenHash : head;
      if (!known || !saved.lastPostHash) this.opts.store.set({ ...saved, lastSeenHash: seen, lastPostHash: saved.lastPostHash ?? seen });
      await this.watcher.start();
    } catch (err) {
      this.onProblem(err);
    }
  }

  stop(): void {
    this.started = false;
    this.session++;
    this.queued = null;
    this.clearWaiting();
    this.watcher.off('activity', this.onActivity);
    this.watcher.off('error', this.onProblem);
    this.watcher.stop();
  }

  /** Nudges now, skipping the cooldown and the decision. Resolves when done; failures go to 'problem'. */
  forceNudge(): Promise<void> {
    return this.request('forced');
  }

  /** The user opened a post, so the character calms down and the count starts again. */
  async posted(): Promise<void> {
    const head = await headHash(this.repoPath);
    const s = this.opts.store.get();
    this.opts.store.set({ ...s, lastPostHash: head ?? s.lastPostHash, asked: 0 });
  }

  private readonly onActivity = ({ trigger }: { trigger: Trigger }): void => void this.request(trigger);

  private readonly onProblem = (err: unknown): void => {
    this.emit('problem', err instanceof Error ? err : new Error(String(err)));
  };

  /** One evaluation at a time; requests that arrive meanwhile collapse into one more. */
  private request(trigger: Trigger): Promise<void> {
    this.queued = stronger(this.queued, trigger);
    this.current ??= this.drain().finally(() => {
      this.current = null;
    });
    return this.current;
  }

  private async drain(): Promise<void> {
    while (this.queued) {
      const trigger = this.queued;
      this.queued = null;
      try {
        const nudged = await this.evaluate(trigger);
        // The user asked for a nudge while one was already on its way.
        if (nudged && this.queued === 'forced') this.queued = null;
      } catch (err) {
        this.onProblem(err);
      }
    }
  }

  private async evaluate(trigger: Trigger): Promise<boolean> {
    const session = this.session;
    const forced = trigger === 'forced';
    if (!forced && this.deferForCooldown(trigger)) return false;

    // Read before collecting: a commit landing in between is reported twice rather than never.
    const head = await headHash(this.repoPath);
    const since = this.opts.store.get().lastSeenHash;
    let ctx = await collectContext(this.repoPath, { trigger, since });
    if (forced && ctx.commits.length === 0) ctx = await collectContext(this.repoPath, { trigger });
    const nothingNew = ctx.commits.length === 0 && (trigger === 'commit' || ctx.changedFiles.length === 0);
    if (!forced && nothingNew) return false;

    const brain = this.opts.brain();
    // On "no" lastSeenHash stays put, so these commits come along with the next activity.
    if (!forced && !(await brain.decide(ctx)).nudge) return false;
    if (session !== this.session) return false;

    const { asked, lastPostHash } = this.opts.store.get();
    const unposted = lastPostHash ? await countOwnCommits(this.repoPath, lastPostHash) : null;
    const tone: Tone = { language: this.opts.language?.() ?? 'hinglish', asked, unposted };
    const line = await brain.line(ctx, tone);
    const speech = await brain.speak(line, tone.language).catch((err: unknown) => {
      this.onProblem(err);
      return null;
    });
    if (session !== this.session) return false;

    this.clearWaiting();
    const saved = this.opts.store.get();
    this.opts.store.set({ ...saved, lastNudgeAt: this.now(), lastSeenHash: head ?? since, asked: saved.asked + 1 });
    this.emit('nudge', { ctx, line: line.text, speech, level: pushiness(asked) });
    return true;
  }

  /** True when still cooling down; the activity is then looked at again when the cooldown ends. */
  private deferForCooldown(trigger: Trigger): boolean {
    const last = this.opts.store.get().lastNudgeAt;
    if (last === null) return false;
    // The upper bound covers a system clock that was set back.
    const left = Math.min(last + this.cooldownMs - this.now(), this.cooldownMs);
    if (left <= 0) return false;
    this.waiting = stronger(this.waiting, trigger);
    clearTimeout(this.cooldownTimer);
    this.cooldownTimer = setTimeout(() => {
      const pending = this.waiting;
      this.clearWaiting();
      if (pending) void this.request(pending);
    }, Math.min(left, 2 ** 31 - 1));
    return true;
  }

  private clearWaiting(): void {
    clearTimeout(this.cooldownTimer);
    this.waiting = null;
  }
}
