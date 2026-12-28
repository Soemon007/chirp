import type { PostCategory, PostEvidence } from '../posts/types';
import type { Language } from '../shared/types';

export type Preset = 'full_project' | 'build_update';
export type VoiceMode = 'captions' | 'stock' | 'recorded';
export type MediaKind = 'still' | 'clip';
export type MediaRelation = 'illustration' | 'proof' | 'later_demo';
export type ReviewState = 'candidate' | 'approved' | 'rejected';

/** Coordinates within the captured frame, expressed as a fraction from zero to one. */
export interface Region { x: number; y: number; width: number; height: number }
export interface CaptureRegion { crop: Region; mask: Region | null }
export const wholeFrame: Region = { x: 0, y: 0, width: 1, height: 1 };

export function validRegion(value: unknown): value is Region {
  if (!value || typeof value !== 'object') return false;
  const { x, y, width, height } = value as Region;
  return [x, y, width, height].every(Number.isFinite) && x >= 0 && y >= 0 &&
    width >= 0.01 && height >= 0.01 && x + width <= 1.000001 && y + height <= 1.000001;
}

export interface VideoSource {
  projectId: string;
  planId: string;
  draftId: string;
  title: string;
  category: PostCategory;
  language: Language;
  draft: string;
  facts: PostEvidence[];
  fingerprint: string;
}

export interface VisualDescription { summary: string; relevance: number; legibility: number }

export interface MediaAsset {
  id: string;
  kind: MediaKind;
  label: string;
  mime: string;
  seconds: number;
  bytes: number;
  recordedAt: string;
  origin: 'capture' | 'import' | 'sample';
  review: ReviewState;
  checksum: string;
  expiresAt: string | null;
  visual?: VisualDescription;
  eventId?: string;
  relation?: MediaRelation;
  commit?: string;
  reveal?: { at: number; words: string[] };
  capture?: { session: string; startedAt: string; source: string; region: CaptureRegion };
}

export interface VideoBeat {
  id: string;
  sourceId: string;
  label: string;
  line: string;
  spoken?: string;
  delivery?: 'curious' | 'animated' | 'explaining' | 'warm';
  prosody?: BeatProsody;
  assetId: string | null;
  from: number;
  to: number;
  seconds: number;
  reveal?: { at: number; phrase: string };
  locked?: boolean;
}

export const spokenLine = (beat: VideoBeat) => beat.spoken ?? beat.line;

export type NarrativeRole = 'general' | 'transition' | 'technical' | 'fact' | 'reveal' | 'takeaway';
export interface BeatProsody {
  role: NarrativeRole;
  importance: 'normal' | 'high';
  delivery: NonNullable<VideoBeat['delivery']>;
  clauses: { text: string; pace: number; pauseAfterMs: number }[];
}

export interface VideoPlan {
  version: 1;
  id: string;
  draftId: string;
  preset: Preset;
  language: Language;
  title: string;
  sample: boolean;
  director?: 'sarvam-105b' | 'local';
  beats: VideoBeat[];
}

export interface RenderShot {
  beat: VideoBeat;
  media?: { kind: MediaKind; mime: string; bytes: Uint8Array; note?: string };
  reveal?: { at: number; phrases: string[] };
  metric?: { label: string; phrase: string };
}

export interface SpokenWord { text: string; start: number; end: number }
export interface AudioPart { bytes: Uint8Array; pauseAfterMs: number }
export interface StoryAudio { bytes: Uint8Array; frames: number[]; speechEnds: number[]; words?: SpokenWord[] }

export interface StoryRender {
  title: string;
  sample: boolean;
  height: 1280 | 1920;
  shots: RenderShot[];
  audio?: StoryAudio;
}
