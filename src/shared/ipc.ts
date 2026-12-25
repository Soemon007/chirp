import type { CommitInfo, Drafts, Platform, Speech } from './types';

/** The single state the renderer draws. Main owns it and pushes every change. */
export type UiState =
  | { view: 'hidden' }
  | { view: 'setup'; hasKey: boolean; folder: string | null; error?: string }
  | { view: 'nudge'; line: string; speech: Speech | null; mock: boolean }
  | { view: 'drafting'; platform: Platform; mock: boolean }
  | { view: 'draft'; platform: Platform; drafts: Drafts; commits: CommitInfo[]; sentSummary: string; mock: boolean }
  /** pasteNeeded: the text was too long for the link, so the share box is empty and the user has to paste. */
  | { view: 'opened'; platform: Platform; pasteNeeded?: boolean }
  | { view: 'error'; message: string; canRetry: boolean };

export type UiAction =
  | { type: 'choose'; platform: Platform }
  | { type: 'not-now' }
  | { type: 'open'; platform: Platform; text: string }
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
