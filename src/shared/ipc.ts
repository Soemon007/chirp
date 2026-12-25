import type { CommitInfo, Drafts, Language, Platform, Speech } from './types';

/** A screenshot the user can paste into the post. It never leaves the computer. */
export interface PictureView { preview: string }
export interface PictureChoice { id: string; name: string; preview: string }
/** Preview only: read out by the computer's own voice, because there is no Sarvam key to make a real one. */
export interface StandInVoice { text: string; lang: string }
/** The folder the bird sleeps in, drawn as its nest. */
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
  | { view: 'drafting'; platform: Platform; mock: boolean }
  | { view: 'draft'; platform: Platform; drafts: Drafts; commits: CommitInfo[]; sentSummary: string; mock: boolean;
      language: Language; picture: PictureView | null; /** Open windows to pick from, while the picker is open. */ choices: PictureChoice[] | null }
  /** pasteNeeded: the text was too long for the link, so the share box is empty and the user has to paste. */
  | { view: 'opened'; platform: Platform; pasteNeeded?: boolean; hasPicture: boolean; clipboard: ClipboardHolds }
  | { view: 'error'; message: string; canRetry: boolean };

export type UiAction =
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
  /** The sleeping bird was clicked. */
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
  /** A folder dropped on the bird. Only the preload script can learn its path. */
  dropFolder(file: File): void;
  frost(r: GlassRect | null): void;
  /** Horizontal distance since the drag began, or null when it ends. */
  drag(dx: number | null): void;
  /** Renderer has loaded and wants the current state. */
  ready(): void;
}

declare global {
  interface Window { chirp: ChirpApi }
}
