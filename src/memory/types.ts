export const claimKinds = ['approach', 'experiment', 'outcome', 'metric', 'learning'] as const;
export type ClaimKind = (typeof claimKinds)[number];
export const relationKinds = ['replaces', 'evaluates', 'results_in', 'motivates', 'derived_from', 'related_to'] as const;
export type RelationKind = (typeof relationKinds)[number];
export const statuses = ['observed', 'inferred', 'unresolved', 'confirmed', 'corrected', 'rejected'] as const;
export type Status = (typeof statuses)[number];
export type Confidence = 'low' | 'medium' | 'high';

export interface ProjectLocation { root: string; scope: string }
export interface GitSnapshot { head: string | null; tips: string[]; recent: string[] }
export interface GitCommit {
  hash: string;
  parents: string[];
  authoredAt: string;
  committedAt: string;
  subject: string;
  body: string;
}
export interface Evidence {
  id: string;
  source: 'commit' | 'diff' | 'artifact' | 'conversation' | 'media';
  ref: string;
  excerpt?: string;
}
export interface AspectCandidate { key: string; name: string; description: string; paths: string[] }
export interface Aspect extends AspectCandidate { id: string }
export interface Metric { name: string; value: number; unit: string; conditions: string }
export interface ApproachDetails {
  phase: 'introduced' | 'attempted' | 'modified' | 'replaced' | 'abandoned';
  rationale: string | null;
}
export interface ExperimentDetails {
  objective: string;
  configuration: string;
  observations: string;
}
export interface Claim {
  kind: ClaimKind;
  summary: string;
  detail: string;
  status: Status;
  confidence: Confidence;
  evidence: string[];
  approach: ApproachDetails | null;
  experiment: ExperimentDetails | null;
  metric: Metric | null;
  outcome: 'success' | 'failure' | 'mixed' | null;
}
export interface QuestionCandidate {
  text: string;
  purpose: 'clarify' | 'reflect';
  significance: number;
  story: number;
  uncertainty: number;
  missingContext: number;
  novelty: number;
  claimIndex: number | null;
}
export interface EventCandidate {
  key: string;
  title: string;
  aspects: string[];
  claims: Claim[];
  questions: QuestionCandidate[];
}
export interface RelationCandidate {
  from: string;
  to: string;
  kind: RelationKind;
  evidence: string[];
  confidence: Confidence;
}
export interface Analysis { aspects: AspectCandidate[]; events: EventCandidate[]; relations: RelationCandidate[] }
export interface StoredClaim extends Claim { id: string; evidenceSources: Evidence[] }
export interface StoredEvent {
  id: string;
  commit: string | null;
  title: string;
  occurredAt: string;
  analyzedAt: string | null;
  insertedAt: string;
  aspects: Aspect[];
  claims: StoredClaim[];
  reflections: string[];
  media: { file: string; kind: 'recording' | 'screenshot' }[];
}
export interface MemoryQuestion { id: string; eventId: string; text: string; commit: string | null }
