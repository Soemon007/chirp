import type { PostCategory, PostEvidence } from '../posts/types';
import type { Language } from '../shared/types';

export type Preset = 'full_project' | 'build_update';
export const videoFormats = {
  portrait_9_16: { label: 'Portrait (9:16)', width: 1080, height: 1920 },
  landscape_16_9: { label: 'Landscape (16:9)', width: 1920, height: 1080 },
} as const;
export type VideoFormat = keyof typeof videoFormats;
export type VoiceMode = 'captions' | 'stock' | 'recorded';
export type MediaKind = 'still' | 'clip';
export type MediaRelation = 'illustration' | 'proof' | 'later_demo';
export type ReviewState = 'candidate' | 'approved' | 'rejected';
export const shotRoles = ['context', 'evidence', 'process', 'atmosphere', 'reaction', 'failure', 'success', 'metric', 'demo', 'architecture'] as const;
export type ShotRole = typeof shotRoles[number];
export const beatRoles = ['hook', 'introduction', 'initial_approach', 'conflict', 'turning_point', 'implementation', 'payoff', 'reflection'] as const;
export type BeatRole = typeof beatRoles[number];
export const layouts = ['full_screen_candid', 'focused_screenshot', 'focused_screen', 'screenshot_montage', 'screen_with_facecam', 'screen_candid_split',
  'metric_reveal', 'architecture_diagram', 'reflection'] as const;
export type SceneLayout = typeof layouts[number];
export const transitions = ['hard_cut', 'camera_click', 'quick_fade', 'push_in', 'metric_reveal', 'title_enter'] as const;
export type Transition = typeof transitions[number];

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
  projectName?: string;
  category: PostCategory;
  language: Language;
  draft: string;
  facts: PostEvidence[];
  relations?: PostEvidence[];
  fingerprint: string;
}

export interface FocusRegion {
  id: string;
  type: 'error' | 'code' | 'metric' | 'interface' | 'subject';
  rect: Region;
  confidence: number;
}

export interface VisualCue {
  id: string;
  sourceTimeMs: number;
  type: 'failure' | 'success' | 'metric' | 'process';
  /** User or fixture supplied alternatives for matching aligned narration. */
  phrases: string[];
}

export interface VisualDescription {
  summary: string;
  relevance: number;
  legibility: number;
  roles?: ShotRole[];
  focusRegions?: FocusRegion[];
}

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
  roles?: ShotRole[];
  focusRegions?: FocusRegion[];
  visualCues?: VisualCue[];
  eventId?: string;
  relation?: MediaRelation;
  commit?: string;
  reveal?: { at: number; words: string[] };
  capture?: { session: string; startedAt: string; source: string; region: CaptureRegion };
}

export interface StoryShot {
  assetId: string;
  role: ShotRole;
  layout: SceneLayout;
  sourceFromMs: number;
  sourceToMs: number;
  focusRegionId?: string;
  facecamId?: string;
  preferredDurationMs?: number;
  transitionIn?: Transition;
  manualCue?: { at: number; phrase: string };
  reveal?: { sourceCueId: string; spokenPhrase: string };
}

export interface StoryDiagram {
  nodes: { id: string; label: string; sourceId: string }[];
  edges: { from: string; to: string; label: string; sourceId: string }[];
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
  role?: BeatRole;
  shots?: StoryShot[];
  diagram?: StoryDiagram;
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
  version: 1 | 2;
  id: string;
  draftId: string;
  preset: Preset;
  language: Language;
  title: string;
  sample: boolean;
  director?: 'sarvam-105b' | 'local';
  opening?: OpeningTitle;
  hook?: { type: 'failure' | 'metric' | 'curiosity' | 'contrast' | 'learning' | 'visual'; beatId: string;
    line: string; sourceIds: string[]; visualCandidates: string[] };
  style?: StoryStyle;
  beats: VideoBeat[];
}

export interface OpeningTitle {
  projectName: string;
  displayTitle: string;
  animation: 'subtle_scale' | 'slide' | 'fade';
  durationMs: number;
  hookSourceId?: string;
}

export interface StoryStyle {
  effects: boolean;
  clickVolume: number;
  flash: boolean;
  reducedMotion: boolean;
}

export const defaultStoryStyle: StoryStyle = { effects: true, clickVolume: 0.12, flash: true, reducedMotion: false };

type RenderMedia = { kind: MediaKind; mime: string; bytes: Uint8Array; note?: string; seconds?: number };
export interface RenderVisual {
  shot: StoryShot;
  media: RenderMedia;
  facecam?: RenderMedia;
  focus?: Region;
  reveal?: { at: number; phrases: string[]; outcome?: 'failure' | 'success' | 'metric' };
}

export interface RenderMetric { label: string; phrases: string[]; conditions: string; sourceId: string }
export interface RenderShot {
  beat: VideoBeat;
  visuals: RenderVisual[];
  metrics: RenderMetric[];
}

export interface SpokenWord { text: string; start: number; end: number }
export interface AudioPart { bytes: Uint8Array; pauseAfterMs: number }
export interface StoryAudio { bytes: Uint8Array; frames: number[]; speechEnds: number[]; pausesMs?: number[][]; words?: SpokenWord[] }

export interface StoryRender {
  title: string;
  opening?: OpeningTitle;
  style: StoryStyle;
  sample: boolean;
  format: VideoFormat;
  preview: boolean;
  shots: RenderShot[];
  audio?: StoryAudio;
  warnings?: string[];
}
