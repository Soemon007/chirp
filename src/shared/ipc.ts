import type { CommitInfo, DiaryEntry, Drafts, Language, Platform, Speech } from './types';

/** A screenshot the user can paste into the post. It never leaves the computer. */
export interface PictureView { preview: string }
export interface PictureChoice { id: string; name: string; preview: string }
/** Preview only: read out by the computer's own voice, because there is no Sarvam key to make a real one. */
export interface StandInVoice { text: string; lang: string }
/** The folder the penguin sleeps in, drawn as its nest. */
export interface NestView {
  /** Null until the user has given it one. */
  name: string | null;
  /** Stays in view between nudges. */
  nap: boolean;
  /** Pixels at the bottom of the window that are behind the Dock. */
  sink: number;
  /** Corner radius of the frosted window behind the bubble; 0 where there is none. */
  glass: number;
}
/** Where the bubble is right now, for the frosted window behind it. */
export interface GlassRect { x: number; y: number; width: number; height: number; opacity: number }
export type ClipboardHolds = 'text' | 'picture';

/** The single state the renderer draws. Main owns it and pushes every change. */
export type UiState =
  | { view: 'hidden' }
  | { view: 'setup'; hasKey: boolean; folder: string | null; /** Preview: any folder will do, and it is never opened. */ pretend?: boolean; error?: string }
  | { view: 'nudge'; line: string; speech: Speech | null; standIn?: StandInVoice; level: 0 | 1 | 2 | 3; mock: boolean }
  /** One question. `id` tells a new question from more news about the same one, so that half an answer isn't lost. */
  | { view: 'ask'; id: number; line: string; speech: Speech | null; standIn?: StandInVoice; evidence: string; mock: boolean;
      /** The user came to tell something, instead of being asked. */ logged: boolean;
      phase: 'question' | 'hearing' | 'heard'; heard?: string; problem?: string; canRetry?: boolean; pretend?: boolean; waiting: number }
  | { view: 'saved'; line: string; waiting: number }
  | { view: 'diary'; entries: DiaryEntry[]; waiting: number }
  | { view: 'drafting'; platform: Platform; mock: boolean }
  | { view: 'draft'; platform: Platform; drafts: Drafts; commits: CommitInfo[]; /** The answers it was written from. */ quotes: string[]; sentSummary: string; mock: boolean;
      language: Language; picture: PictureView | null; /** Open windows to pick from, while the picker is open. */ choices: PictureChoice[] | null }
  /** pasteNeeded: the text was too long for the link, so the share box is empty and the user has to paste. */
  | { view: 'opened'; platform: Platform; pasteNeeded?: boolean; hasPicture: boolean; clipboard: ClipboardHolds }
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
  | { type: 'open'; platform: Platform; text: string }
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
  | { type: 'save-key'; key: string }
  | { type: 'retry' }
  | { type: 'close' };

export interface ChirpApi {
  onState(cb: (s: UiState) => void): void;
  send(a: UiAction): void;
  /** Whether the pointer is over something clickable; elsewhere the window lets clicks through. */
  setInteractive(on: boolean): void;
  onNest(cb: (n: NestView) => void): void;
  /** A folder dropped on the penguin. Only the preload script can learn its path. */
  dropFolder(file: File): void;
  /** Asks the system for the microphone. False when the user has said no. */
  microphone(): Promise<boolean>;
  frost(r: GlassRect | null): void;
  /** Horizontal distance since the drag began, or null when it ends. */
  drag(dx: number | null): void;
  /** Renderer has loaded and wants the current state. */
  ready(): void;
}

declare global {
  interface Window { chirp: ChirpApi }
}
