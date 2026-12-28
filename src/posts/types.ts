import type { Language, Platform } from '../shared/types';

export const categories = {
  full_project: 'Full Project', build_update: 'Build Update', technical_deep_dive: 'Technical Deep Dive',
  failure_to_breakthrough: 'Failure to Breakthrough', experiment_results: 'Experiment & Results',
  learning_experience: 'Learning & Experience', feature_launch: 'Feature Launch',
} as const;
export type PostCategory = keyof typeof categories;
export const tones = ['personal_technical', 'conversational', 'professional', 'storytelling'] as const;
export type PostTone = (typeof tones)[number];
export interface PostRequest {
  category: PostCategory;
  platform: Platform;
  language: Language;
  tone: PostTone;
  aspectId?: string;
  eventId?: string;
  from?: string;
  to?: string;
  link?: string;
  context?: string;
}
export interface PostOptions {
  aspects: { id: string; name: string }[];
  events: { id: string; title: string }[];
  saved: { id: string; title: string }[];
  available: boolean;
}
export type SourceType = 'approach' | 'experiment' | 'outcome' | 'metric' | 'learning' | 'conversation' | 'development_event' | 'event_relation';
export interface PostEvidence {
  entity_type: SourceType;
  entity_id: string;
  eventId: string;
  text: string;
  detail: string;
  status: string;
  at: string;
  conversationIds: string[];
  relatedEventId?: string;
  references?: string[];
  metric?: { name: string; value: number; unit: string; conditions: string };
  outcome?: 'success' | 'failure' | 'mixed';
}
export const beats = ['obstacles', 'constraints', 'approaches', 'decisions', 'trade_offs', 'milestones', 'outcomes', 'learnings', 'unknowns', 'next_steps'] as const;
export type Beat = (typeof beats)[number];
export interface PlanClaim {
  claim_id: string;
  text: string;
  evidence_refs: { entity_type: SourceType; entity_id: string }[];
  confirmation_status: string;
}
export interface PostPlan {
  schema_version: '1.0';
  project_id: string;
  post_type: PostCategory;
  scope: { type: 'project' | 'period' | 'aspect' | 'story'; aspect_ids: string[]; event_ids: string[]; start_time: string | null; end_time: string | null };
  story: { central_theme: string; audience: string; developer_role: string | null };
  narrative: Record<Beat, PlanClaim[]> & { context: PlanClaim | null };
  evidence: { metrics: PostEvidence[]; experiments: PostEvidence[]; commits: string[]; conversations: PostEvidence[]; event_relations: PostEvidence[] };
  presentation: { platform: Platform; language: Language; tone: PostTone; hook_angle: string; links: string[]; hashtags: string[]; invite: string | null };
}
export interface EvidenceBreakdown { text: string; status: string; source: string; references?: string[] }
export interface GroundedDraft { text: string; evidence: EvidenceBreakdown[]; coverage: string | null; used: string[]; revisionId?: string }
