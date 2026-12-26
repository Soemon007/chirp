import { SarvamError, type ChatOptions } from '../core/sarvam';
import { redactSecrets } from '../core/redact';
import { MemoryAnalyzer } from './analyze';
import { availableRoots, frontier, newCommits, readCommit, seedContext, snapshot } from './git';
import type { MemoryStore } from './store';
import type { MemoryQuestion, ProjectLocation } from './types';

export function memoryIssue(error: unknown) {
  return error instanceof SarvamError ? error.friendly : 'Project memory could not finish. Chirp will retry.';
}

const EMPTY = { aspects: [], events: [], relations: [] };

export class MemoryWorker {
  private readonly abort = new AbortController();
  private readonly analyzer: MemoryAnalyzer;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running = false;
  private rerun = false;
  private seedRetry = 0;

  constructor(private readonly options: {
    store: MemoryStore;
    project: string;
    location: ProjectLocation;
    client: { chat(options: ChatOptions): Promise<string> };
    language: () => string;
    question: (question: MemoryQuestion, signal: AbortSignal) => Promise<void>;
    changed: () => void;
    intervalMs?: number;
  }) {
    this.analyzer = new MemoryAnalyzer({
      chat: (request) => {
        this.abort.signal.throwIfAborted();
        return options.client.chat({ ...request, signal: this.abort.signal });
      },
    });
  }

  stop() {
    this.abort.abort();
    clearTimeout(this.timer);
  }

  wake() {
    if (this.abort.signal.aborted) return;
    clearTimeout(this.timer);
    if (this.running) this.rerun = true;
    else void this.tick();
  }

  private async tick() {
    const { store, project, location, language, changed } = this.options;
    const signal = this.abort.signal;
    this.running = true;
    this.rerun = false;
    let issue: string | null = null;
    try {
      const state = store.state(project);
      if (!state.enabled || !state.baseline) return;
      const seen = await snapshot(location);
      const current = frontier(seen);
      signal.throwIfAborted();
      const excluded = [...new Set([...state.baseline.roots, ...state.frontier])];
      let fresh: string[];
      try {
        fresh = await newCommits(location, current, excluded);
      } catch (error) {
        const roots = await availableRoots(location, excluded);
        if (roots.length === excluded.length) throw error;
        issue = 'Some previous Git checkpoints are no longer available. Chirp kept the history it already captured.';
        fresh = await newCommits(location, current, roots);
      }
      signal.throwIfAborted();
      if (fresh.length || JSON.stringify(current) !== JSON.stringify(state.frontier)) store.discovered(project, fresh, current);
      if (!state.indexed && Date.now() >= this.seedRetry && (state.baseline.head || seen.head)) {
        try {
          const input = await seedContext(location, state.baseline.head ?? seen.head);
          const aspects = input.paths.length ? await this.analyzer.seed(input) : [];
          signal.throwIfAborted();
          store.seed(project, aspects);
        } catch (error) {
          signal.throwIfAborted();
          this.seedRetry = Date.now() + 60_000;
          issue = memoryIssue(error);
        }
      } else if (!state.indexed && this.seedRetry > Date.now()) {
        issue = state.issue;
      }
      for (let i = 0; i < 3; i++) {
        const job = store.nextCommit(project);
        if (!job || job.retryAt > Date.now()) {
          if (job) issue ??= state.issue ?? 'A commit is waiting to be retried.';
          break;
        }
        try {
          const input = await readCommit(location, job.hash);
          signal.throwIfAborted();
          const paths = [...new Set(input.changes.flatMap((item) => [item.path, ...(item.previous ? [item.previous] : [])]))];
          const result = paths.length ? await this.analyzer.commit({
            ...input, changes: input.changes.slice(0, 100), paths: paths.slice(0, 160),
            history: store.history(project, paths), language: language(),
          }) : EMPTY;
          signal.throwIfAborted();
          store.completeCommit(project, input.commit, input.changes, input.evidence, result);
        } catch (error) {
          signal.throwIfAborted();
          issue = memoryIssue(error);
          store.commitFailed(project, job.hash, job.attempts + 1, issue);
        }
      }
      const reply = store.nextReply(project);
      if (reply) {
        try {
          const result = await this.analyzer.reply({
            answer: redactSecrets(reply.answer).slice(0, 4500), question: reply.question, target: reply.target, context: reply.context,
            aspects: store.aspects(project).slice(0, 30).map(({ key, name }) => ({ key, name })),
          });
          signal.throwIfAborted();
          store.completeReply(project, reply.id, result);
        } catch (error) {
          signal.throwIfAborted();
          issue ??= memoryIssue(error);
          store.replyFailed(project, reply.id, reply.attempts + 1, issue);
        }
      }
      const question = store.nextQuestion(project);
      if (question && !signal.aborted) await this.options.question(question, signal);
    } catch (error) {
      if (!signal.aborted) issue = memoryIssue(error);
    } finally {
      this.running = false;
      if (!signal.aborted) {
        try {
          store.setIssue(project, issue);
          changed();
        } catch {
          console.warn('Chirp could not update project memory status.');
        } finally {
          this.timer = setTimeout(() => this.wake(), this.rerun ? 0 : this.options.intervalMs ?? 20_000);
        }
      }
    }
  }
}
