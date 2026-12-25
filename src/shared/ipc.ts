import type { CommitInfo, Drafts, Language, Platform, Speech } from './types';

/** A screenshot the user can paste into the post. It never leaves the computer. */
export interface PictureView { preview: string }
export interface PictureChoice { id: string; name: string; preview: string }
/** Preview only: read out by the computer's own voice, because there is no Sarvam key to make a real one. */
export interface StandInVoice { text: string; lang: string }
export type ClipboardHolds = 'text' | 'picture';

/** The single state the renderer draws. Main owns it and pushes every change. */
export type UiState =
  | { view: 'hidden' }
  | { view: 'setup'; hasKey: boolean; folder: string | null; error?: string }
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
  | { type: 'save-key'; key: string }
  | { type: 'retry' }
  | { type: 'close' };

export interface ChirpApi {
  onState(cb: (s: UiState) => void): void;
  send(a: UiAction): void;
  /** Whether the pointer is over something clickable; elsewhere the window lets clicks through. */
  setInteractive(on: boolean): void;
  /** Renderer has loaded and wants the current state. */
  ready(): void;
}

declare global {
  interface Window { chirp: ChirpApi }
}
