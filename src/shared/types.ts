/** The handoff between the parts. Watcher -> ActivityContext -> Brain -> UI. */

export type Platform = 'x' | 'linkedin';
export type Trigger = 'commit' | 'edit-burst' | 'forced';

export interface CommitInfo {
  hash: string;
  shortHash: string;
  subject: string;
  body: string;
  /** ISO 8601 */
  date: string;
  filesChanged: number;
  insertions: number;
  deletions: number;
}

/** Everything about the project that may leave the machine. Already redacted when it reaches a Brain. */
export interface ActivityContext {
  projectName: string;
  branch: string | null;
  trigger: Trigger;
  /** Newest first. Commits since the last nudge, or the most recent few when forced. */
  commits: CommitInfo[];
  /** `git diff --stat` style summary of uncommitted work; '' when clean. */
  uncommittedStat: string;
  /** Repo-relative paths touched. Ignored and secret files are never listed. */
  changedFiles: string[];
  /** Short excerpt of the diff, capped. */
  diffExcerpt: string;
  /** Start of the README, capped. */
  readmeExcerpt: string;
}

export interface Decision {
  nudge: boolean;
  /** Probability of "yes, worth posting", 0..1 */
  probability: number;
}

export interface Drafts {
  x: string;
  linkedin: string;
  /** Short hashes, always a subset of context.commits */
  sourceCommits: string[];
}

export interface Speech {
  mimeType: string;
  base64: string;
}

/** Implemented by SarvamBrain (live) and MockBrain (no key, UI work and tests). */
export interface Brain {
  readonly isMock: boolean;
  decide(ctx: ActivityContext): Promise<Decision>;
  /** One short sentence the character says, e.g. "You just got the pop-up working. Good time to post?" */
  line(ctx: ActivityContext): Promise<string>;
  /** null when speech is unavailable; the nudge must still work silently. */
  speak(line: string): Promise<Speech | null>;
  draft(ctx: ActivityContext): Promise<Drafts>;
}

export const X_LIMIT = 280;
