import type { DemoStage, DemoStageId, DemoView } from './demo';
import type { Prefs } from './prefs';
import type { GroundedDraft, PostOptions, PostRequest } from '../posts/types';
import type { Clip, CommitInfo, DiaryEntry, Drafts, Language, Platform, Speech } from './types';

/** A screenshot the user can paste into the post. It never leaves the computer. */
export interface PictureView { preview: string }
export interface PictureChoice { id: string; name: string; preview: string }
/** Read out by the computer's own voice when there is no Bulbul clip: without a key, in the preview, or when Sarvam can't be reached. */
export interface StandInVoice { text: string; lang: string }
export const standInFor = (spoken: string, language: Language): StandInVoice => ({ text: spoken, lang: language === 'hinglish' ? 'hi-IN' : 'en-IN' });
/** Something to say about what is already on the screen. */
export interface Utterance { line: string; speech: Speech | null; standIn: StandInVoice }
/** The settings that the penguin and its bubble follow. */
export type Look = Pick<Prefs, 'size' | 'napSize' | 'text' | 'calm' | 'contrast' | 'voice' | 'volume' | 'tellKeys' | 'clipKeys' | 'clipSeconds' | 'hears'>;

/** The folder the penguin sleeps in, drawn as its nest. */
export interface NestView {
  /** Null until the user has given it one. */
  name: string | null;
  /** Stays in view between nudges. */
  nap: boolean;
  /** Pixels at the bottom of the window that are behind the Dock. */
  sink: number;
  /** Whether the last half minute of the screen is being kept. 'off' draws nothing. */
  replay: 'off' | 'on' | 'paused' | /** A clip was just kept. */ 'saved';
  look: Look;
  /** Awake for a moment, to show its size while that is being changed. */
  pose: boolean;
  /** A frosted window follows the bubble, so the bubble's own card lets a little of it through. */
  glass: boolean;
  /** Where the visitor is in the demo, or null outside it. */
  demo: string | null;
}
/** Where the bubble is inside its window, in pixels. */
export interface GlassRect { x: number; y: number; width: number; height: number; opacity: number }
/** The address the page can play a clip from. */
export const clipUrl = (file: string) => `chirp-clip://clip/${encodeURIComponent(file)}`;
export type ClipboardHolds = 'text' | 'picture';

/** The single state the renderer draws. Main owns it and pushes every change. */
export type UiState =
  | { view: 'hidden' }
  /** The very first time: does the user want the tour? */
  | { view: 'welcome' }
  | { view: 'tour' }
  /** The demo: pick a day of the made-up project, then see it before Chirp wakes up. */
  | ({ view: 'demo' } & DemoView)
  | { view: 'demo-stage'; stage: DemoStage }
  | { view: 'setup'; hasKey: boolean; folder: string | null; /** Preview: any folder will do, and it is never opened. */ pretend?: boolean; error?: string; /** The replay is off and could be on. */ offerReplay?: boolean; /** There is a folder already, but the user wants another. */ change?: boolean; /** Running without a key, on purpose. */ sample?: boolean }
  | { view: 'nudge'; line: string; speech: Speech | null; standIn?: StandInVoice; level: 0 | 1 | 2 | 3; mock: boolean }
  /** One question. `id` tells a new question from more news about the same one, so that half an answer isn't lost. */
  | { view: 'ask'; id: number; line: string; speech: Speech | null; standIn?: StandInVoice; evidence: string; mock: boolean;
      /** The user came to tell something, instead of being asked. */ logged: boolean;
      phase: 'question' | 'hearing' | 'heard'; heard?: string; problem?: string; canRetry?: boolean; pretend?: boolean; /** The demo: it has an answer ready, and nothing listens. */ sample?: boolean; waiting: number; /** What the screen showed just before. */ clip: Clip | null }
  | { view: 'saved'; line: string; waiting: number }
  | { view: 'diary'; entries: DiaryEntry[]; waiting: number; /** How many entries have one. */ clips: number }
  /** The short is being cut. */
  | { view: 'filming'; part: number }
  | { view: 'short'; clip: Clip; moments: number }
  /** About the instant replay. blocked: macOS wants the user's word before anything may look at the screen. */
  | { view: 'replay'; state: 'offer' | 'on' | 'blocked' }
  | { view: 'drafting'; platform: Platform; mock: boolean }
  | { view: 'post-scope'; options: PostOptions; platform: Platform; language: Language; mock: boolean; request?: PostRequest; message?: string; clarify?: boolean }
  | { view: 'draft'; platform: Platform; drafts: Drafts; commits: CommitInfo[]; /** The answers it was written from. */ quotes: string[]; sentSummary: string; mock: boolean;
      language: Language; picture: PictureView | null; /** Open windows to pick from, while the picker is open. */ choices: PictureChoice[] | null; /** Goes with the post. */ clip: Clip | null;
      grounded?: GroundedDraft; validationError?: string }
  /** pasteNeeded: the text was too long for the link, so the share box is empty and the user has to paste. */
  | { view: 'opened'; platform: Platform; pasteNeeded?: boolean; hasPicture: boolean; clipboard: ClipboardHolds; clip: Clip | null }
  | { view: 'error'; message: string; canRetry: boolean };

export type UiAction =
  | { type: 'answer'; text: string }
  | { type: 'answer-audio'; bytes: Uint8Array; mimeType: string }
  | { type: 'hear-again' }
  /** The user is about to type, so the window needs the keyboard. */
  | { type: 'typing' }
  | { type: 'write-post' }
  | { type: 'open-diary' }
  | { type: 'forget'; id: string }
  | { type: 'choose'; platform: Platform }
  | { type: 'not-now' }
  | { type: 'open'; platform: Platform; text: string; language?: Language }
  | { type: 'post-generate'; request: PostRequest; skip?: boolean }
  | { type: 'post-variant'; platform: Platform; language: Language; regenerate?: boolean }
  | { type: 'post-quick'; platform?: Platform }
  | { type: 'post-resume'; id: string }
  | { type: 'post-save'; text: string }
  | { type: 'post-video'; text: string }
  | { type: 'copy'; what: ClipboardHolds }
  | { type: 'picture-list' }
  | { type: 'picture-pick'; id: string }
  | { type: 'picture-cancel' }
  | { type: 'picture-remove' }
  | { type: 'pick-folder' }
  | { type: 'drop-folder'; path: string }
  | { type: 'sample-folder' }
  /** The sleeping penguin was clicked. */
  | { type: 'wake' }
  /** The dot on the folder. */
  | { type: 'replay-pause' }
  | { type: 'replay-on' }
  | { type: 'open-privacy' }
  /** Throws away the clip that came with a question, or takes it off the post. */
  | { type: 'clip-remove' }
  | { type: 'clip-show'; file: string }
  | { type: 'clip-drag'; file: string }
  | { type: 'make-short' }
  /** Starts the demo, or goes back to its list of days. */
  | { type: 'demo'; language?: Language }
  | { type: 'demo-stage'; id: DemoStageId }
  | { type: 'demo-play' }
  | { type: 'demo-end' }
  | { type: 'answer-sample' }
  | { type: 'tour-start' }
  | { type: 'tour-end' }
  /** Carry on without a key. */
  | { type: 'sample-mode' }
  | { type: 'get-key' }
  | { type: 'open-settings' }
  /** Turns the voice off, or on again. */
  | { type: 'mute' }
  | { type: 'save-key'; key: string }
  | { type: 'retry' }
  | { type: 'close' };

export interface ChirpApi {
  onState(cb: (s: UiState) => void): void;
  send(a: UiAction): void;
  /** Whether the pointer is over something clickable; elsewhere the window lets clicks through. */
  setInteractive(on: boolean): void;
  onNest(cb: (n: NestView) => void): void;
  onSay(cb: (u: Utterance) => void): void;
  /** A folder dropped on the penguin. Only the preload script can learn its path. */
  dropFolder(file: File): void;
  /** Asks the system for the microphone. False when the user has said no. */
  microphone(): Promise<boolean>;
  /** Horizontal distance since the drag began, or null when it ends. */
  drag(dx: number | null): void;
  /** Where the frosted glass belongs, or null when there is no bubble. */
  frost(at: GlassRect | null): void;
  /** Renderer has loaded and wants the current state. */
  ready(): void;
}

declare global {
  interface Window { chirp: ChirpApi }
}
