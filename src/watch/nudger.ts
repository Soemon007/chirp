import { EventEmitter } from 'node:events';
import { basename } from 'node:path';
import { pushiness, type ActivityContext, type Brain, type Language, type Line, type Moment, type Speech, type Tone, type Trigger } from '../shared/types';
import { standInFor, type StandInVoice } from '../shared/ipc';
import { collectContext, commitExists, countOwnCommits, headHash } from './git';
import { isResultsPath, MomentSpotter } from './moments';
import { ProjectWatcher } from './watcher';

const DEFAULT_COOLDOWN_MS = 2 * 60 * 60_000;
/** Between two questions. A moment that falls inside it is let go: asked later, it would no longer be fresh. */
const QUESTION_COOLDOWN_MS = 30 * 60_000;

export interface NudgeStore {
  lastNudgeAt: number | null;
  lastSeenHash: string | null;
  /** HEAD when the user last opened a post, or when Chirp began watching. */
  lastPostHash: string | null;
  /** Nudges since then. */
  asked: number;
  lastQuestionAt: number | null;
}

export const EMPTY_STORE: NudgeStore = { lastNudgeAt: null, lastSeenHash: null, lastPostHash: null, asked: 0, lastQuestionAt: null };

export interface Nudge {
  ctx: ActivityContext;
  line: string;
  speech: Speech | null;
  standIn?: StandInVoice;
  /** How pushy the line is. */
  level: 0 | 1 | 2 | 3;
}

export interface Question {
  moment: Moment;
  line: string;
  speech: Speech | null;
  standIn?: StandInVoice;
}

export interface NudgerOptions {
  repoPath: string;
  /** Read on every evaluation, so a new API key applies at once. */
  brain: () => Brain;
  /** Read on every evaluation. */
  language?: () => Language;
  /** Diary answers waiting for a post. */
  moments?: () => number;
  cooldownMs?: number;
  questionCooldownMs?: number;
  /** Read every time and wins over the two above, so that a changed setting applies at once. */
  pace?: () => { question: number; nudge: number };
  /** Whether to get annoyed. Read on every evaluation. */
  pushy?: () => boolean;
  /** Whether to speak. Read on every evaluation. */
  voice?: () => boolean;
  /** How long a results file has to stay unchanged before Chirp asks about it. */
  settleMs?: number;
  store: { get(): NudgeStore; set(s: NudgeStore): void };
  now?: () => number;
  watcher?: Pick<ProjectWatcher, 'on' | 'off' | 'start' | 'stop'>;
  checkpoint?: () => void;
  semanticQuestions?: () => boolean;
}

const RANK: Record<Trigger, number> = { 'edit-burst': 0, commit: 1, forced: 2 };
const stronger = (a: Trigger | null, b: Trigger): Trigger => (a && RANK[a] > RANK[b] ? a : b);

/**
 * Decides when to ask and when to nudge. Emits 'question', 'nudge' and 'problem', and for the replay 'moment'
 * (worth keeping, but not asked about) and 'glimpse' (new results were just written).
 */
export class Nudger extends EventEmitter<{ question: [Question]; nudge: [Nudge]; problem: [Error]; moment: [Moment]; glimpse: [] }> {
  private readonly repoPath: string;
  private readonly now: () => number;
  private readonly spotter: MomentSpotter;
  /** HEAD when moments were last looked for. */
  private spottedAt: string | null = null;
  private lookAgain = false;
  private looking: Promise<void> | null = null;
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
    this.now = opts.now ?? Date.now;
    this.spotter = new MomentSpotter(opts.repoPath, (m) => void this.wonder(m), opts.settleMs, this.now);
    this.watcher = opts.watcher ?? new ProjectWatcher(opts.repoPath);
  }

  private get cooldownMs() { return this.opts.pace?.().nudge ?? this.opts.cooldownMs ?? DEFAULT_COOLDOWN_MS; }
  private get questionCooldownMs() { return this.opts.pace?.().question ?? this.opts.questionCooldownMs ?? QUESTION_COOLDOWN_MS; }
  /** For when there is no clip. */
  private standIn(line: Line, language: Language, speech: Speech | null): { standIn?: StandInVoice } {
    return speech || !(this.opts.voice?.() ?? true) ? {} : { standIn: standInFor(line.spoken, language) };
  }
  private async speak(line: Line, language: Language): Promise<Speech | null> {
    return (this.opts.voice?.() ?? true) ? this.opts.brain().speak(line, language) : null;
  }

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    const session = this.session;
    this.watcher.on('activity', this.onActivity);
    this.watcher.on('saved', this.onSaved);
    this.watcher.on('error', this.onProblem);
    try {
      const saved = this.opts.store.get();
      const known = saved.lastSeenHash !== null && (await commitExists(this.repoPath, saved.lastSeenHash));
      const head = await headHash(this.repoPath);
      if (session !== this.session) return;
      this.spottedAt = head;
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
    this.watcher.off('saved', this.onSaved);
    this.watcher.off('error', this.onProblem);
    this.spotter.stop();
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

  /** The question for a user who came to tell something. */
  async askFor(moment: Moment): Promise<Question> {
    const brain = this.opts.brain();
    const language = this.opts.language?.() ?? 'hinglish';
    const line = await brain.ask(moment, basename(this.repoPath), language);
    const speech = await this.speak(line, language).catch(() => null);
    return { moment, line: line.text, speech, ...this.standIn(line, language, speech) };
  }

  private readonly onSaved = (paths: string[]): void => {
    // By the time new numbers have settled, the screen has moved on.
    if (paths.some(isResultsPath)) this.emit('glimpse');
    this.spotter.saved(paths);
  };

  private readonly onActivity = ({ trigger }: { trigger: Trigger }): void => {
    if (trigger !== 'commit') return void this.request(trigger);
    this.opts.checkpoint?.();
    this.lookAgain = true;
    this.looking ??= this.lookUntilQuiet().finally(() => { this.looking = null; });
  };

  /** Commits that land while Chirp is still looking at the last one are taken together. */
  private async lookUntilQuiet(): Promise<void> {
    let asked = false;
    while (this.lookAgain) {
      this.lookAgain = false;
      asked = (await this.lookBack()) || asked;
    }
    // Two interruptions for one commit is one too many. The post can wait until the nudge cooldown is over;
    // without a cooldown the commit comes along with the next one.
    if (this.started && (!asked || this.cooldownMs > 0)) void this.request('commit');
  }

  /** Is there something to ask about the commits that just landed? */
  private async lookBack(): Promise<boolean> {
    try {
      const since = this.spottedAt;
      this.spottedAt = await headHash(this.repoPath);
      if (this.spottedAt === since) return false;
      const moment = await this.spotter.committed(since);
      if (moment && this.opts.semanticQuestions?.()) {
        this.emit('moment', moment);
        return false;
      }
      return moment !== null && (await this.wonder(moment));
    } catch (err) {
      this.onProblem(err);
      return false;
    }
  }

  private async wonder(moment: Moment): Promise<boolean> {
    if (!this.started) return false;
    const { session } = this;
    const last = this.opts.store.get().lastQuestionAt;
    // Never negative for long: the clock may have been set back.
    if (last !== null && Math.abs(this.now() - last) < this.questionCooldownMs) {
      this.emit('moment', moment); // worth keeping, not worth another interruption
      return false;
    }
    const at = this.now();
    this.opts.store.set({ ...this.opts.store.get(), lastQuestionAt: at, lastNudgeAt: at });
    try {
      const question = await this.askFor(moment);
      if (session !== this.session) return false;
      this.emit('question', question);
      return true;
    } catch (err) {
      this.onProblem(err);
      return false;
    }
  }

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

    const { asked: putOff, lastPostHash } = this.opts.store.get();
    const asked = (this.opts.pushy?.() ?? true) ? putOff : 0;
    const unposted = lastPostHash ? await countOwnCommits(this.repoPath, lastPostHash) : null;
    const tone: Tone = { language: this.opts.language?.() ?? 'hinglish', asked, unposted, moments: this.opts.moments?.() ?? 0 };
    const line = await brain.line(ctx, tone);
    const speech = await this.speak(line, tone.language).catch((err: unknown) => {
      this.onProblem(err);
      return null;
    });
    if (session !== this.session) return false;

    this.clearWaiting();
    const saved = this.opts.store.get();
    this.opts.store.set({ ...saved, lastNudgeAt: this.now(), lastSeenHash: head ?? since, asked: saved.asked + 1 });
    this.emit('nudge', { ctx, line: line.text, speech, ...this.standIn(line, tone.language, speech), level: pushiness(asked) });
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
