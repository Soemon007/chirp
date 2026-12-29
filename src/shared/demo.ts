import type { Language } from './types';

/** The days of the made-up project that the demo can show, in order. */
export const DEMO_STAGES = ['started', 'stuck', 'results', 'ready'] as const;
export type DemoStageId = (typeof DEMO_STAGES)[number];

/** One day of it, as the bubble shows it. */
export interface DemoStage {
  id: DemoStageId;
  day: number;
  title: string;
  /** What just happened, in one sentence. */
  story: string;
  /** What made Chirp wake up. */
  noticed: string;
  /** Newest first. */
  commits: { shortHash: string; subject: string }[];
  /** All commits so far, of which `commits` are the newest. */
  total: number;
  seen: boolean;
}

export interface DemoView { stages: DemoStage[]; language: Language }
