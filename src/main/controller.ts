import type { ClipboardHolds, PictureChoice, PictureView, StandInVoice, UiAction, UiState } from '../shared/ipc';
import type { ActivityContext, Brain, Drafts, Language, Platform, Speech } from '../shared/types';
import { planOpen } from './compose';
import { sentSummary } from './summary';

export interface Nudge { ctx: ActivityContext; line: string; speech: Speech | null; standIn?: StandInVoice; level: 0 | 1 | 2 | 3 }

/** A screenshot. The camera keeps the full-size image; this is the handle to it. */
export type Picture = PictureView;

export interface ControllerDeps {
  push(state: UiState): void;
  brain(): Brain;
  redact(ctx: ActivityContext): ActivityContext;
  friendly(error: unknown): string;
  /** True when only a different key will help. */
  isKeyProblem(error: unknown): boolean;
  copy(text: string): Promise<void>;
  openExternal(url: string): Promise<void>;
  copyPicture(picture: Picture): Promise<void>;
  listWindows(): Promise<PictureChoice[]>;
  takeWindow(id: string): Promise<Picture | null>;
  /** Which language the draft opens in. */
  language(): Language;
  /** The compose page opened, so the character can calm down. */
  posted(): void;
  /** Asks the watcher for a nudge right now. */
  forceNudge(): Promise<void>;
  /** Used for the setup view. */
  setup(): { hasKey: boolean; folder: string | null; pretend?: boolean };
}

const OPENED_MS = 7_000;
const PASTE_MS = 14_000;
/** Long enough to go to the browser, paste, and come back for the other half. */
const PICTURE_MS = 90_000;

/** Owns the UI state. Every change bumps `turn`; async work checks it before touching the screen. */
export class Controller {
  state: UiState = { view: 'hidden' };
  private turn = 0;
  private nudge: Nudge | null = null;
  private drafts: Drafts | null = null;
  private picture: Picture | null = null;
  private choices: PictureChoice[] | null = null;
  /** The text as it was when the compose page opened. */
  private openedText = '';
  private platform: Platform = 'x';
  private retry: (() => void) | null = null;
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly deps: ControllerDeps) {}

  /** Returns false when the user is in the middle of something the nudge must not replace. */
  onNudge(n: Nudge, picture: Picture | null = null): boolean {
    if (!['hidden', 'nudge', 'error', 'opened'].includes(this.state.view)) return false;
    this.nudge = n;
    this.drafts = null;
    this.picture = picture;
    this.choices = null;
    this.show({ view: 'nudge', line: n.line, speech: n.speech, level: n.level, mock: this.deps.brain().isMock, ...(n.standIn ? { standIn: n.standIn } : {}) });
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
    this.choices = null;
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

  /** Folders, the key and waking the bird need Electron, so main handles those. */
  handle(a: Exclude<UiAction, { type: 'pick-folder' | 'drop-folder' | 'sample-folder' | 'save-key' | 'wake' }>): void {
    switch (a.type) {
      case 'choose':
        if (this.nudge) void this.write(a.platform);
        return;
      case 'open':
        if (this.state.view === 'draft') void this.open(a.platform, a.text);
        return;
      case 'copy':
        if (this.state.view === 'opened') void this.copyAgain(a.what);
        return;
      case 'picture-list':
        if (this.state.view === 'draft') void this.changePicture(async () => { this.choices = await this.deps.listWindows(); });
        return;
      case 'picture-pick':
        if (this.state.view === 'draft') {
          void this.changePicture(async () => { this.picture = (await this.deps.takeWindow(a.id)) ?? this.picture; this.choices = null; });
        }
        return;
      case 'picture-cancel':
      case 'picture-remove':
        if (this.state.view !== 'draft') return;
        this.choices = null;
        if (a.type === 'picture-remove') this.picture = null;
        this.showDraft(this.drafts!);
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

  private async changePicture(work: () => Promise<void>) {
    const turn = this.turn;
    const { picture } = this;
    try {
      await work();
    } catch {
      this.choices = null;
    }
    if (turn === this.turn) return this.showDraft(this.drafts!);
    // The user moved on while the windows were being read.
    this.choices = null;
    this.picture = picture;
  }

  private showDraft(drafts: Drafts) {
    const ctx = this.deps.redact(this.nudge!.ctx);
    const mock = this.deps.brain().isMock;
    this.show({
      view: 'draft', platform: this.platform, drafts, mock,
      commits: ctx.commits.filter((c) => drafts.sourceCommits.includes(c.shortHash)),
      sentSummary: sentSummary(ctx, mock),
      language: this.deps.language(), picture: this.picture, choices: this.choices,
    });
  }

  private async open(platform: Platform, text: string) {
    const turn = this.turn;
    const { url, pasteNeeded } = planOpen(platform, text);
    this.platform = platform;
    this.openedText = text;
    // Text first: LinkedIn's prefill link is undocumented and may arrive empty.
    await this.deps.copy(text).catch(() => {});
    try {
      await this.deps.openExternal(url);
    } catch {
      if (turn !== this.turn) return;
      const name = platform === 'x' ? 'X' : 'LinkedIn';
      this.retry = () => void this.open(platform, text);
      this.show({ view: 'error', canRetry: true, message: `Your browser didn't open ${name}. Your post is on the clipboard, so you can paste it there yourself.` });
      return;
    }
    this.deps.posted();
    if (turn !== this.turn) return;
    // X's link is documented and carries the text, so the clipboard is free for the screenshot.
    // Everywhere else the text stays until the user asks for the picture.
    const swapped = !!this.picture && platform === 'x' && !pasteNeeded && (await this.copied(this.deps.copyPicture(this.picture)));
    if (turn !== this.turn) return;
    this.showOpened(swapped ? 'picture' : 'text', pasteNeeded);
  }

  private async copyAgain(what: ClipboardHolds) {
    if (this.state.view !== 'opened') return;
    const pasteNeeded = !!this.state.pasteNeeded;
    const turn = this.turn;
    if (what === 'picture' && !this.picture) return;
    const ok = await this.copied(what === 'text' ? this.deps.copy(this.openedText) : this.deps.copyPicture(this.picture!));
    // The bubble only ever claims what is really on the clipboard.
    if (ok && turn === this.turn) this.showOpened(what, pasteNeeded);
  }

  private copied(work: Promise<void>): Promise<boolean> {
    return work.then(() => true, () => false);
  }

  private showOpened(clipboard: ClipboardHolds, pasteNeeded: boolean) {
    const hasPicture = !!this.picture;
    const shown = this.show({ view: 'opened', platform: this.platform, hasPicture, clipboard, ...(pasteNeeded ? { pasteNeeded } : {}) });
    this.timer = setTimeout(() => { if (shown === this.turn) this.hide(); }, hasPicture ? PICTURE_MS : pasteNeeded ? PASTE_MS : OPENED_MS);
  }

  private show(state: UiState): number {
    clearTimeout(this.timer);
    this.state = state;
    this.deps.push(state);
    return ++this.turn;
  }
}
