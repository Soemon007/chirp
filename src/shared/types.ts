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
/** What the user answers in. `hindi` leaves it to Saaras, which tells Hindi, English and the mix apart by itself. */
export type Hears = 'hindi' | 'tamil' | 'marathi';

/** How the character should sound right now. */
export interface Tone {
  language: Language;
  /** Nudges since the user last opened a post. 0 the first time; higher is pushier. */
  asked: number;
  /** The user's commits since then, or null when it can't be counted. */
  unposted: number | null;
  /** Diary answers that no post has used yet. */
  moments?: number;
}

export interface Line {
  /** Shown in the bubble. Hinglish is in Roman letters, as people type it. */
  text: string;
  /** Given to the voice. Bulbul needs Hindi words in Devanagari. */
  spoken: string;
}

/** Something that just happened while building, and that only the person at the keyboard can explain. */
export type Moment =
  /** A commit after a long stretch on one file. */
  | { kind: 'struggle'; file: string; minutes: number; subject: string; commit: string }
  /** A commit that puts back or throws away what an earlier one did. */
  | { kind: 'reverted'; file: string; /** What was given up. */ abandoned: string; commit: string }
  /** New numbers in a results file. */
  | { kind: 'results'; file: string; metric?: { name: string; before: string; after: string } }
  /** The user came to tell something. */
  | { kind: 'logged' };

/** A video on this computer, either half a minute of the screen or a finished short. */
export interface Clip { file: string; /** A small still, as a data: URL. */ poster: string; seconds: number }

/** One moment in the build diary: what the user said about it, in their own words, or a clip of it, or both. */
export interface DiaryEntry {
  id: string;
  /** ISO 8601 */
  at: string;
  kind: Moment['kind'];
  /** What set it off, e.g. "alerts.ts, 2 h 10 min". '' when the user came by themselves. */
  evidence: string;
  question: string;
  /** '' when there is only a clip. */
  answer: string;
  /** Short hash of the commit it belongs to. */
  commit: string | null;
  /** When a post made from it was opened. */
  postedAt: string | null;
  clip: Clip | null;
}

export interface Recording { mimeType: string; bytes: Uint8Array }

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
  /** One question about the moment. Never throws. */
  ask(moment: Moment, project: string, language: Language): Promise<Line>;
  /** Turns a spoken answer into text. `names` are project words that are easy to mishear. */
  transcribe(recording: Recording, names: string[], hears?: Hears): Promise<string>;
  /** Writes from the diary first, with the activity as proof. */
  draft(ctx: ActivityContext, diary?: DiaryEntry[]): Promise<Drafts>;
}

export const X_LIMIT = 280;

/** 0 friendly, 1 nudging, 2 teasing, 3 fed up. */
export const pushiness = (asked: number): 0 | 1 | 2 | 3 => Math.max(0, Math.min(3, Math.floor(asked))) as 0 | 1 | 2 | 3;
