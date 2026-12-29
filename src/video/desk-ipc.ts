import type { CaptureRegion, MediaAsset, MediaRelation, Preset, Region, ShotRole, StoryStyle, VideoFormat, VideoPlan, VoiceMode } from './types';
import type { TimelineDiagnostics } from './timeline';

export interface CaptureWindow { id: string; name: string; preview: string }
export interface DeskMedia extends MediaAsset { poster: string; url: string }
export interface DeskState {
  empty: boolean;
  sample: boolean;
  story: string;
  preset: Preset;
  format: VideoFormat;
  narration: VoiceMode;
  cloud: boolean;
  visualEnabled: boolean;
  alignEnabled: boolean;
  style: StoryStyle;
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
  diagnostics?: TimelineDiagnostics;
}

export type DeskAction =
  | { type: 'state' | 'windows' | 'stop' | 'still' | 'clip' | 'pin' | 'import' | 'generate' | 'preview' | 'export' | 'cancel' }
  | { type: 'start'; id: string; region: CaptureRegion }
  | { type: 'voice' | 'visual' | 'align'; enabled: boolean }
  | { type: 'preset'; preset: Preset }
  | { type: 'format'; format: VideoFormat }
  | { type: 'narration'; mode: VoiceMode }
  | { type: 'style'; style: StoryStyle }
  | { type: 'visual-role'; id: string; role: ShotRole | null }
  | { type: 'focus'; id: string; rect: Region | null }
  | { type: 'approve' | 'remove' | 'analyze'; id: string }
  | { type: 'attach'; id: string; eventId: string; relation: MediaRelation }
  | { type: 'shot'; beatId: string; assetId: string | null; index?: number }
  | { type: 'shot-composition'; beatId: string; index: number; facecamId: string | null; split: boolean }
  | { type: 'trim'; beatId: string; from: number; to: number; seconds: number; index?: number; reveal?: { at: number; phrase: string } }
  | { type: 'move'; beatId: string; delta: -1 | 1 }
  | { type: 'lock' | 'drop' | 'recorded'; beatId: string }
  | { type: 'sample'; preset: Preset };

export interface DeskApi {
  send(action: DeskAction): Promise<DeskState>;
  subscribe(callback: (state: DeskState) => void): void;
}

declare global { interface Window { videoDesk: DeskApi } }
