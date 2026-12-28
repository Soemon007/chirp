import type { Prefs } from './prefs';

export interface SettingsView {
  prefs: Prefs;
  folder: string | null;
  memory: { enabled: boolean; busy: boolean; issue: string | null; available: boolean };
  /** 'sample': running without a key, on purpose. */
  key: 'saved' | 'none' | 'sample';
  /** The preview has no key and no real project. */
  pretend: boolean;
  /** Null where Chirp can't start with the computer. */
  login: boolean | null;
  /** The user has dragged the penguin somewhere. */
  moved: boolean;
  problem: { about: keyof Prefs | 'key'; text: string } | null;
}

export type SettingsAction =
  | { type: 'prefs'; prefs: Partial<Prefs> }
  | { type: 'key'; key: string }
  | { type: 'login'; on: boolean }
  | { type: 'memory'; folder: string; enabled: boolean }
  | { type: 'memory-retry'; folder: string }
  | { type: 'folder' | 'tour' | 'clips' | 'video-studio' | 'reset' | 'reset-spot' | 'get-key' };

export interface SettingsApi {
  onView(cb: (v: SettingsView) => void): void;
  send(a: SettingsAction): void;
}

declare global {
  interface Window { settings: SettingsApi }
}
