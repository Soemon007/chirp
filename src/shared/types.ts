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

export type Language = 'hinglish' | 'english';

/** How the character should sound right now. */
export interface Tone {
  language: Language;
  /** Nudges since the user last opened a post. 0 the first time; higher is pushier. */
  asked: number;
  /** The user's commits since then, or null when it can't be counted. */
  unposted: number | null;
}

export interface Line {
  /** Shown in the bubble. Hinglish is in Roman letters, as people type it. */
  text: string;
  /** Given to the voice. Bulbul needs Hindi words in Devanagari. */
  spoken: string;
}

export interface PostText {
  x: string;
  linkedin: string;
}

export interface Drafts {
  /** At least one language is there; the other is null if writing it failed. */
  posts: Record<Language, PostText | null>;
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
  /** The short thing the character says, e.g. "Pop-up chal gaya! Post kar dein?" */
  line(ctx: ActivityContext, tone: Tone): Promise<Line>;
  /** null when speech is unavailable; the nudge must still work silently. */
  speak(line: Line, language: Language): Promise<Speech | null>;
  draft(ctx: ActivityContext): Promise<Drafts>;
}

export const X_LIMIT = 280;

/** 0 friendly, 1 nudging, 2 teasing, 3 fed up. */
export const pushiness = (asked: number): 0 | 1 | 2 | 3 => Math.max(0, Math.min(3, Math.floor(asked))) as 0 | 1 | 2 | 3;
