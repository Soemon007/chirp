import type { UiAction, UiState } from '../shared/ipc';
import type { ActivityContext, Brain, Drafts, Platform, Speech } from '../shared/types';
import { planOpen } from './compose';
import { sentSummary } from './summary';

export interface Nudge { ctx: ActivityContext; line: string; speech: Speech | null }

export interface ControllerDeps {
  push(state: UiState): void;
  brain(): Brain;
  redact(ctx: ActivityContext): ActivityContext;
  friendly(error: unknown): string;
  /** True when only a different key will help. */
  isKeyProblem(error: unknown): boolean;
  copy(text: string): void;
  openExternal(url: string): Promise<void>;
  /** Asks the watcher for a nudge right now. */
  forceNudge(): Promise<void>;
  /** Used for the setup view. */
  setup(): { hasKey: boolean; folder: string | null };
}

const OPENED_MS = 7_000;
const PASTE_MS = 14_000;

/** Owns the UI state. Every change bumps `turn`; async work checks it before touching the screen. */
export class Controller {
  state: UiState = { view: 'hidden' };
  private turn = 0;
  private nudge: Nudge | null = null;
  private drafts: Drafts | null = null;
  private platform: Platform = 'x';
  private retry: (() => void) | null = null;
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly deps: ControllerDeps) {}

  /** Returns false when the user is in the middle of something the nudge must not replace. */
  onNudge(n: Nudge): boolean {
    if (!['hidden', 'nudge', 'error', 'opened'].includes(this.state.view)) return false;
    this.nudge = n;
    this.drafts = null;
    this.show({ view: 'nudge', line: n.line, speech: n.speech, mock: this.deps.brain().isMock });
    return true;
  }

  showSetup(error?: string) {
    this.show({ view: 'setup', ...this.deps.setup(), ...(error ? { error } : {}) });
  }

  showError(error: unknown, retry?: () => void) {
    if (this.deps.isKeyProblem(error)) return this.showSetup(this.deps.friendly(error));
    this.retry = retry ?? null;
    this.show({ view: 'error', message: this.deps.friendly(error), canRetry: !!retry });
  }

  hide() {
    this.show({ view: 'hidden' });
  }

  async force(): Promise<void> {
    const turn = this.turn;
    try {
      await this.deps.forceNudge();
    } catch (e) {
      if (turn === this.turn) this.showError(e, () => void this.force());
    }
  }

  /** Choosing a folder and saving a key need Electron, so main handles those two. */
  handle(a: Exclude<UiAction, { type: 'pick-folder' | 'save-key' }>): void {
    switch (a.type) {
      case 'choose':
        if (this.nudge) void this.write(a.platform);
        return;
      case 'open':
        if (this.state.view === 'draft') void this.open(a.platform, a.text);
        return;
      case 'retry': {
        const again = this.state.view === 'error' ? this.retry : null;
        again?.();
        return;
      }
      case 'not-now':
      case 'close':
        this.hide();
    }
  }

  private async write(platform: Platform) {
    const nudge = this.nudge!;
    this.platform = platform;
    if (this.drafts) return this.showDraft(this.drafts);
    const brain = this.deps.brain();
    const turn = this.show({ view: 'drafting', platform, mock: brain.isMock });
    try {
      const drafts = await brain.draft(nudge.ctx);
      if (turn !== this.turn) return;
      this.drafts = drafts;
      this.showDraft(drafts);
    } catch (e) {
      if (turn === this.turn) this.showError(e, () => void this.write(platform));
    }
  }

  private showDraft(drafts: Drafts) {
    const ctx = this.deps.redact(this.nudge!.ctx);
    const mock = this.deps.brain().isMock;
    this.show({
      view: 'draft', platform: this.platform, drafts, mock,
      commits: ctx.commits.filter((c) => drafts.sourceCommits.includes(c.shortHash)),
      sentSummary: sentSummary(ctx, mock),
    });
  }

  private async open(platform: Platform, text: string) {
    const turn = this.turn;
    const { url, pasteNeeded } = planOpen(platform, text);
    // Clipboard first: LinkedIn's prefill link is undocumented and may arrive empty.
    this.deps.copy(text);
    try {
      await this.deps.openExternal(url);
    } catch {
      if (turn !== this.turn) return;
      const name = platform === 'x' ? 'X' : 'LinkedIn';
      this.retry = () => void this.open(platform, text);
      this.show({ view: 'error', canRetry: true, message: `Your browser didn't open ${name}. Your post is on the clipboard, so you can paste it there yourself.` });
      return;
    }
    if (turn !== this.turn) return;
    const shown = this.show({ view: 'opened', platform, ...(pasteNeeded ? { pasteNeeded } : {}) });
    this.timer = setTimeout(() => { if (shown === this.turn) this.hide(); }, pasteNeeded ? PASTE_MS : OPENED_MS);
  }

  private show(state: UiState): number {
    clearTimeout(this.timer);
    this.state = state;
    this.deps.push(state);
    return ++this.turn;
  }
}
