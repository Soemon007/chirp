import type { Shot } from '../core/story';

/** What the hidden studio window makes: a finished video and a small still of it. */
export interface Footage { bytes: Uint8Array; /** data: URL */ poster: string; seconds: number }

export type StudioJob =
  /** Set this moment apart, in case it turns out to matter. */
  | { do: 'hold' }
  | { do: 'stop' }
  /** How much to remember. */
  | { do: 'keep'; seconds: number }
  /** `held`: the moment set apart earlier, if there is one. */
  | { do: 'save'; id: number; held: boolean }
  | { do: 'film'; id: number; shots: Shot[]; clips: Uint8Array[]; nest: string; sample: boolean };

export type StudioNews =
  | { is: 'done'; id: number; footage: Footage | null }
  | { is: 'failed'; id: number; reason: string }
  | { is: 'progress'; id: number; part: number }
  /** The system ended the recording: a display was unplugged, or the user stopped it from the menu bar. */
  | { is: 'ended' };

export interface StudioApi {
  onJob(cb: (job: StudioJob) => void): void;
  tell(news: StudioNews): void;
}

declare global {
  interface Window { studio: StudioApi; startReplay(): Promise<void> }
}
