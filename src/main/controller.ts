import type { ClipboardHolds, PictureChoice, PictureView, StandInVoice, UiAction, UiState } from '../shared/ipc';
import { evidence } from '../core/moments';
import type { ActivityContext, Brain, Clip, DiaryEntry, Drafts, Language, Line, Moment, Platform, Recording, Speech, Hears } from '../shared/types';
import { planOpen } from './compose';
import { sentSummary } from './summary';
import type { DiaryAccess } from './diary';
import { PostProblem, type PostService } from '../posts/service';
import type { GroundedDraft, PostRequest } from '../posts/types';
import type { VideoSource } from '../video/types';

export interface Nudge { ctx: ActivityContext; line: string; speech: Speech | null; standIn?: StandInVoice; level: 0 | 1 | 2 | 3 }

export interface Question {
  moment: Moment;
  line: string;
  speech: Speech | null;
  standIn?: StandInVoice;
  clip?: Clip | null;
  /** The demo: the brain has an answer ready. */
  sample?: boolean;
  memory?: { id: string; commit: string | null; skip: () => void };
}

/** A screenshot. The camera keeps the full-size image; this is the handle to it. */
export type Picture = PictureView;

export interface ControllerDeps {
  posts?(): PostService | null;
  openVideo?(source: () => VideoSource): Promise<void>;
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
  diary(): DiaryAccess;
  /** Recent work, for a post the user asks for. */
  recentWork(): Promise<ActivityContext>;
  /** The picture for such a post, if there is one. */
  postPicture(): Picture | null;
  /** Project words that are easy to mishear. */
  hears(): Hears;
  names(moment: Moment): string[];
  /** Used for the setup view. */
  setup(): { hasKey: boolean; folder: string | null; pretend?: boolean; offerReplay?: boolean; sample?: boolean };
  /** What to show instead of nothing. Called only when that is about to happen. */
  home?(): UiState | null;
  /** The demo: the next step waits for the visitor. */
  patient?(): boolean;
  /** Moves a clip to the bin. */
  binClip(clip: Clip): void;
  /** Cuts the diary's clips into one short. `progress` counts from 0 to 1. */
  film(progress: (part: number) => void): Promise<{ clip: Clip; moments: number }>;
}

const SAVED_MS = 9_000;
const OPENED_MS = 7_000;
const PASTE_MS = 14_000;
/** Long enough to go to the browser, paste, and come back for the other half. */
const PICTURE_MS = 90_000;

export function savedLine(waiting: number, language: Language): Line {
  if (language === 'english') {
    const text = waiting === 1 ? 'Got it. One story in the diary.' : `Got it. ${waiting} stories in the diary.`;
    return { text, spoken: text };
  }
  return waiting === 1
    ? { text: 'Likh liya! Diary mein ek kahani hai.', spoken: 'लिख लिया! Diary में एक कहानी है।' }
    : { text: `Likh liya! Diary mein ${waiting} kahaniyan hain.`, spoken: `लिख लिया! Diary में ${waiting} कहानियाँ हैं।` };
}

/** Owns the UI state. Every change bumps `turn`; async work checks it before touching the screen. */
export class Controller {
  state: UiState = { view: 'hidden' };
  private turn = 0;
  private nudge: Nudge | null = null;
  private question: Question | null = null;
  private questionId = 0;
  private recording: Recording | null = null;
  /** The diary entries the current drafts were written from. */
  private used: DiaryEntry[] = [];
  private drafts: Drafts | null = null;
  private grounded: { service: PostService; id: string; request: PostRequest; draft: GroundedDraft } | null = null;
  private postScope: PostService | null = null;
  /** The video that goes with the post. */
  private clip: Clip | null = null;
  private filming = false;
  private picture: Picture | null = null;
  private choices: PictureChoice[] | null = null;
  /** The text as it was when the compose page opened. */
  private openedText = '';
  private platform: Platform = 'x';
  private retry: (() => void) | null = null;
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly deps: ControllerDeps) {}

  get canInterrupt() { return ['hidden', 'demo-stage', 'nudge', 'saved', 'error', 'opened'].includes(this.state.view); }

  /** Returns false when the user is in the middle of something the nudge must not replace. */
  onNudge(n: Nudge, picture: Picture | null = null): boolean {
    if (!this.canInterrupt) return false;
    this.nudge = n;
    this.grounded = null;
    this.postScope = null;
    this.drafts = null;
    this.clip = null;
    this.picture = picture;
    this.choices = null;
    this.show({ view: 'nudge', line: n.line, speech: n.speech, level: n.level, mock: this.deps.brain().isMock, ...(n.standIn ? { standIn: n.standIn } : {}) });
    return true;
  }

  /** Like a nudge, it never replaces something the user is in the middle of. A question the user asked for replaces a question. */
  onQuestion(q: Question): boolean {
    if (!this.canInterrupt) return false;
    this.question = { ...q };
    this.questionId++;
    this.recording = null;
    this.showQuestion('question');
    return true;
  }

  /** The user has nothing to say, but the clip is still worth having. */
  shelve(q: Pick<Question, 'moment' | 'clip'>) {
    if (!q.clip) return;
    try {
      this.deps.diary().add({ kind: q.moment.kind, evidence: evidence(q.moment), question: '', answer: '', commit: 'commit' in q.moment ? q.moment.commit : null, clip: q.clip });
    } catch { /* The video itself is safe in its folder. */ }
  }

  private showQuestion(phase: 'question' | 'hearing' | 'heard', more: { heard?: string; problem?: string; canRetry?: boolean } = {}): number {
    const { line, speech, standIn, moment, clip, sample } = this.question!;
    return this.show({
      view: 'ask', id: this.questionId, line, speech, evidence: evidence(moment), mock: this.deps.brain().isMock,
      logged: moment.kind === 'logged' && !clip && !this.question!.memory, clip: clip ?? null,
      phase, waiting: this.deps.diary().waiting().length, ...(standIn ? { standIn } : {}), ...(sample ? { sample } : {}), ...(this.deps.setup().pretend ? { pretend: true } : {}), ...more,
    });
  }

  private async hear() {
    const { recording, question } = this;
    if (!recording || !question) return;
    const turn = this.showQuestion('hearing');
    try {
      const heard = await this.deps.brain().transcribe(recording, this.deps.names(question.moment), this.deps.hears());
      if (turn !== this.turn) return;
      if (heard) this.recording = null;
      this.showQuestion('heard', heard ? { heard } : { problem: "I didn't catch any words. Say it again, or type it." });
    } catch (e) {
      // The recording is kept, so that nobody has to say it twice.
      if (turn === this.turn) this.showQuestion('heard', { problem: this.deps.friendly(e), canRetry: true });
    }
  }

  private answer(text: string) {
    const { moment, line, clip, memory } = this.question!;
    const diary = this.deps.diary();
    try {
      diary.add({ kind: moment.kind, evidence: evidence(moment), question: line, answer: text,
        commit: memory?.commit ?? ('commit' in moment ? moment.commit : null), clip: clip ?? null }, memory?.id);
    } catch {
      this.showQuestion('heard', { problem: "I couldn't save that to the diary. Check that the disk isn't full, then save again." });
      return;
    }
    this.question = null;
    this.recording = null;
    const waiting = diary.waiting().length;
    const shown = this.show({ view: 'saved', line: savedLine(waiting, this.deps.language()).text, waiting });
    if (!this.deps.patient?.()) this.timer = setTimeout(() => { if (shown === this.turn) this.hide(); }, SAVED_MS);
  }

  showDiary() {
    const diary = this.deps.diary();
    const entries = diary.all().reverse();
    this.show({ view: 'diary', entries, waiting: diary.waiting().length, clips: entries.filter((e) => e.clip).length });
  }

  /** The answer to turning the replay on, or the offer to. */
  showReplay(state: 'offer' | 'on' | 'blocked') {
    const shown = this.show({ view: 'replay', state });
    if (state === 'on') this.timer = setTimeout(() => { if (shown === this.turn) this.hide(); }, SAVED_MS);
  }

  async makeShort(): Promise<void> {
    if (this.filming) return;
    this.filming = true;
    const turn = this.show({ view: 'filming', part: 0 });
    try {
      const { clip, moments } = await this.deps.film((part) => {
        // The same view with a longer bar, so it isn't a new turn.
        if (turn === this.turn) this.deps.push((this.state = { view: 'filming', part }));
      });
      // Closed meanwhile: it comes back when it is done, unless the user has moved on to something else.
      if (turn === this.turn || this.state.view === 'hidden') this.show({ view: 'short', clip, moments });
    } catch (e) {
      if (turn === this.turn) this.showError(e, () => void this.makeShort());
    } finally {
      this.filming = false;
    }
  }

  /** The user wants a post now, without a nudge first. `clip` goes with it. */
  async writePost(clip: Clip | null = null, quick = false) {
    this.grounded = null;
    this.postScope = quick ? null : this.deps.posts?.() ?? null;
    if (this.postScope) {
      this.clip = clip;
      this.picture = this.deps.postPicture();
      this.choices = null;
      return this.showPostScope();
    }
    const turn = this.show({ view: 'drafting', platform: this.platform, mock: this.deps.brain().isMock });
    try {
      const ctx = await this.deps.recentWork();
      if (turn !== this.turn) return;
      this.nudge = { ctx, line: '', speech: null, level: 0 };
      this.drafts = null;
      this.clip = clip;
      this.picture = this.deps.postPicture();
      this.choices = null;
      await this.write(this.platform);
    } catch (e) {
      if (turn === this.turn) this.showError(e, () => void this.writePost(clip, quick));
    }
  }

  private showPostScope(request?: PostRequest, message?: string, clarify = false) {
    const options = this.postScope?.options();
    if (!options) return;
    this.show({ view: 'post-scope', options, platform: request?.platform ?? this.platform, mock: this.deps.brain().isMock,
      language: request?.language ?? this.deps.language(), request, message, clarify });
  }

  private async startGrounded(request: PostRequest, skip = false) {
    const service = this.postScope;
    if (!service) return;
    const turn = this.show({ view: 'drafting', platform: request.platform, mock: this.deps.brain().isMock });
    try {
      const result = await service.start(request, skip);
      if (turn !== this.turn) return;
      if (result.kind !== 'ready') return this.showPostScope(request, result.message, result.kind === 'clarify');
      this.grounded = { service, id: result.id, request, draft: result.draft };
      this.used = this.deps.diary().all().filter((entry) => result.used.includes(entry.id));
      this.clip ??= this.used.findLast((entry) => entry.clip)?.clip ?? null;
      this.showGrounded();
    } catch (error) {
      if (turn === this.turn) this.showPostScope(request, error instanceof PostProblem ? error.message : this.deps.friendly(error));
    }
  }

  private showGrounded(validationError?: string) {
    const at = this.grounded;
    if (!at) return;
    this.platform = at.request.platform;
    const posts: Drafts['posts'] = { english: null, hinglish: null };
    posts[at.request.language] = { x: '', linkedin: '', [this.platform]: at.draft.text };
    const mock = this.deps.brain().isMock;
    this.show({ view: 'draft', platform: this.platform, drafts: { posts, sourceCommits: [] }, mock, commits: [], quotes: [],
      sentSummary: mock ? 'Sample project evidence from this computer.' : 'Selected project evidence and draft text', language: at.request.language, picture: this.picture,
      choices: this.choices, clip: this.clip, grounded: at.draft, validationError });
  }

  private async groundedVariant(platform: Platform, language: Language) {
    const at = this.grounded;
    if (!at) return;
    const turn = this.show({ view: 'drafting', platform, mock: this.deps.brain().isMock });
    try {
      const draft = await at.service.generate(at.id, platform, language);
      if (turn !== this.turn) return;
      this.grounded = { ...at, draft, request: { ...at.request, platform, language } };
      this.used = this.deps.diary().all().filter((entry) => draft.used.includes(entry.id));
      this.showGrounded();
    } catch (error) {
      if (turn === this.turn) this.showGrounded(error instanceof PostProblem ? error.message : this.deps.friendly(error));
    }
  }

  private async saveGrounded(text: string) {
    const at = this.grounded;
    if (!at) return;
    const turn = this.turn;
    try {
      const draft = await at.service.validate(at.id, at.request.platform, at.request.language, text);
      if (turn !== this.turn) return;
      this.grounded = { ...at, draft };
      this.used = this.deps.diary().all().filter((entry) => draft.used.includes(entry.id));
      this.showGrounded();
    } catch (error) {
      if (turn === this.turn) this.showGrounded(error instanceof PostProblem ? error.message : this.deps.friendly(error));
    }
  }

  private async makeVideo(text: string) {
    const at = this.grounded;
    if (!at || this.state.view !== 'draft' || !this.deps.openVideo) return;
    if (text.trim() !== at.draft.text.trim()) {
      this.showGrounded('Verify and save the edited text before making a video.');
      return;
    }
    try {
      const revision = at.draft.revisionId;
      if (!revision) throw new PostProblem('Save this verified draft before making a video.');
      await this.deps.openVideo(() => at.service.videoSource(at.id, revision));
    } catch (error) {
      if (this.grounded === at && this.state.view === 'draft') {
        this.showGrounded(error instanceof PostProblem ? error.message : this.deps.friendly(error));
      }
    }
  }

  /** `change`: ask for another folder although there is one. */
  showSetup(error?: string, change = false) {
    this.show({ view: 'setup', ...this.deps.setup(), ...(error ? { error } : {}), ...(change ? { change } : {}) });
  }

  /** The demo's own two screens. */
  showDemo(state: Extract<UiState, { view: 'demo' | 'demo-stage' }>) { this.show(state); }

  showTour(view: 'welcome' | 'tour') { this.show({ view }); }

  showError(error: unknown, retry?: () => void) {
    if (this.deps.isKeyProblem(error)) return this.showSetup(this.deps.friendly(error));
    this.retry = retry ?? null;
    this.show({ view: 'error', message: this.deps.friendly(error), canRetry: !!retry });
  }

  hide() {
    this.choices = null;
    this.show(this.deps.home?.() ?? { view: 'hidden' });
  }

  async force(): Promise<void> {
    const turn = this.turn;
    try {
      await this.deps.forceNudge();
    } catch (e) {
      if (turn === this.turn) this.showError(e, () => void this.force());
    }
  }

  /** Folders, the key and waking the penguin need Electron, so main handles those. */
  handle(a: Exclude<UiAction, { type: 'pick-folder' | 'drop-folder' | 'sample-folder' | 'save-key' | 'wake' | 'typing' | 'replay-pause' | 'replay-on' | 'open-privacy' | 'clip-show' | 'clip-drag' | 'tour-start' | 'tour-end' | 'sample-mode' | 'get-key' | 'open-settings' | 'mute' | 'demo' | 'demo-stage' | 'demo-play' | 'demo-end' }>): void {
    switch (a.type) {
      case 'answer':
        if (this.state.view === 'ask') this.answer(a.text);
        return;
      case 'answer-audio':
        if (this.state.view !== 'ask' || this.state.phase === 'hearing') return;
        this.recording = { bytes: a.bytes, mimeType: a.mimeType };
        void this.hear();
        return;
      case 'answer-sample':
        if (this.state.view !== 'ask' || !this.question?.sample || this.state.phase === 'hearing') return;
        this.recording = { bytes: new Uint8Array(), mimeType: 'audio/wav' };
        void this.hear();
        return;
      case 'hear-again':
        if (this.state.view === 'ask' && this.state.phase === 'heard') void this.hear();
        return;
      case 'write-post':
        void this.writePost(this.state.view === 'short' ? this.state.clip : null);
        return;
      case 'open-diary':
        this.showDiary();
        return;
      case 'forget':
        if (this.state.view !== 'diary') return;
        {
          const clip = this.state.entries.find((e) => e.id === a.id)?.clip;
          try { this.deps.diary().forget(a.id); } catch (e) { return this.showError(e); }
          if (clip) this.deps.binClip(clip);
        }
        this.showDiary();
        return;
      case 'make-short':
        void this.makeShort();
        return;
      case 'clip-remove':
        if (this.state.view === 'draft') {
          this.clip = null;
          this.showDraft(this.drafts!);
        } else if (this.state.view === 'ask' && this.question?.clip) {
          this.deps.binClip(this.question.clip);
          this.question.clip = null;
          const { heard: _, ...rest } = this.state;
          this.show({ ...rest, clip: null });
        }
        return;
      case 'choose':
        if (this.grounded) void this.groundedVariant(a.platform, this.grounded.request.language);
        else if (this.nudge) {
          this.platform = a.platform;
          this.postScope = this.state.view === 'nudge' ? this.deps.posts?.() ?? null : null;
          if (this.postScope) this.showPostScope();
          else void this.write(a.platform);
        }
        return;
      case 'post-quick':
        if (this.state.view === 'post-scope') {
          this.platform = a.platform ?? this.platform;
          void this.writePost(this.clip, true);
        }
        return;
      case 'post-save':
        if (this.state.view === 'draft') void this.saveGrounded(a.text);
        return;
      case 'post-video':
        void this.makeVideo(a.text);
        return;
      case 'post-resume':
        if (this.state.view === 'post-scope' && this.postScope) {
          try {
            const service = this.postScope;
            const saved = service.resume(a.id);
            this.grounded = { service, id: a.id, ...saved };
            this.used = this.deps.diary().all().filter((entry) => saved.draft.used.includes(entry.id));
            this.clip ??= this.used.findLast((entry) => entry.clip)?.clip ?? null;
            this.showGrounded();
          } catch (error) {
            this.showPostScope(undefined, error instanceof PostProblem ? error.message : this.deps.friendly(error));
          }
        }
        return;
      case 'post-generate':
        if (this.state.view === 'post-scope') void this.startGrounded(a.request, a.skip);
        return;
      case 'post-variant':
        if (this.state.view === 'draft' && this.grounded) void this.groundedVariant(a.platform, a.language);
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
      const diary = this.deps.diary().waiting();
      const drafts = await brain.draft(nudge.ctx, diary);
      if (turn !== this.turn) return;
      this.used = diary;
      this.clip ??= diary.findLast((e) => e.clip)?.clip ?? null;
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
    if (this.grounded) return this.showGrounded();
    const ctx = this.deps.redact(this.nudge!.ctx);
    const mock = this.deps.brain().isMock;
    this.show({
      view: 'draft', platform: this.platform, drafts, mock,
      commits: ctx.commits.filter((c) => drafts.sourceCommits.includes(c.shortHash)),
      quotes: this.used.map((e) => e.answer),
      sentSummary: sentSummary(ctx, mock, this.used.length),
      language: this.deps.language(), picture: this.picture, choices: this.choices, clip: this.clip,
    });
  }

  private async open(platform: Platform, text: string) {
    const turn = this.turn;
    const grounded = this.grounded;
    const diary = this.deps.diary();
    if (grounded) {
      try {
        if (platform !== grounded.request.platform) throw new PostProblem('Generate a draft for this platform first.');
        if (text.trim() === grounded.draft.text) grounded.service.check(grounded.id);
        else {
          const checked = await grounded.service.validate(grounded.id, platform, grounded.request.language, text);
          if (turn !== this.turn) return;
          this.used = diary.all().filter((entry) => checked.used.includes(entry.id));
        }
        if (turn !== this.turn) return;
      } catch (error) {
        if (turn === this.turn) this.showGrounded(error instanceof PostProblem ? error.message : this.deps.friendly(error));
        return;
      }
    }
    const { url, pasteNeeded } = planOpen(platform, text);
    this.platform = platform;
    this.openedText = text;
    const usedIds = this.used.map((entry) => entry.id);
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
    try { diary.posted(usedIds); } catch { /* At worst they are offered for the next post too. */ }
    if (turn !== this.turn) return;
    this.deps.posted();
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
    const shown = this.show({ view: 'opened', platform: this.platform, hasPicture, clipboard, ...(pasteNeeded ? { pasteNeeded } : {}), clip: this.clip });
    this.timer = setTimeout(() => { if (shown === this.turn) this.hide(); }, hasPicture ? PICTURE_MS : pasteNeeded ? PASTE_MS : OPENED_MS);
  }

  private show(state: UiState): number {
    clearTimeout(this.timer);
    if (state.view !== 'ask' && this.question) {
      this.question.memory?.skip();
      this.shelve(this.question);
      this.question = null;
    }
    this.state = state;
    this.deps.push(state);
    return ++this.turn;
  }
}
