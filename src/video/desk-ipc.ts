import type { CaptureRegion, MediaAsset, MediaRelation, Preset, VideoPlan, VoiceMode } from './types';

export interface CaptureWindow { id: string; name: string; preview: string }
export interface DeskMedia extends MediaAsset { poster: string; url: string }
export interface DeskState {
  empty: boolean;
  sample: boolean;
  story: string;
  preset: Preset;
  narration: VoiceMode;
  cloud: boolean;
  visualEnabled: boolean;
  alignEnabled: boolean;
  /** “Hey Chirp” needs the Windows speech recognizer. */
  handsFree: boolean;
  listening: boolean;
  source: string | null;
  windows: CaptureWindow[];
  events: { id: string; label: string }[];
  media: DeskMedia[];
  plan: VideoPlan | null;
  preview: string | null;
  progress: number | null;
  busy: boolean;
  status: string;
  recorded: string[];
  syncedReveals: number;
}

export type DeskAction =
  | { type: 'state' | 'windows' | 'stop' | 'still' | 'clip' | 'pin' | 'import' | 'generate' | 'preview' | 'export' | 'cancel' }
  | { type: 'start'; id: string; region: CaptureRegion }
  | { type: 'voice' | 'visual' | 'align'; enabled: boolean }
  | { type: 'preset'; preset: Preset }
  | { type: 'narration'; mode: VoiceMode }
  | { type: 'approve' | 'remove' | 'analyze'; id: string }
  | { type: 'attach'; id: string; eventId: string; relation: MediaRelation }
  | { type: 'shot'; beatId: string; assetId: string | null }
  | { type: 'trim'; beatId: string; from: number; to: number; seconds: number; reveal?: { at: number; phrase: string } }
  | { type: 'move'; beatId: string; delta: -1 | 1 }
  | { type: 'lock' | 'drop' | 'recorded'; beatId: string }
  | { type: 'sample'; preset: Preset };

export interface DeskApi {
  send(action: DeskAction): Promise<DeskState>;
  subscribe(callback: (state: DeskState) => void): void;
}

declare global { interface Window { videoDesk: DeskApi } }
