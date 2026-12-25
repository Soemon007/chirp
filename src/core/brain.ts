import { X_LIMIT, type ActivityContext, type Brain, type Decision, type Drafts, type Speech } from '../shared/types';
import { activityMessage, contextForModel, DECIDE, DRAFT_SCHEMA, DRAFT_SYSTEM, LINE_SYSTEM, SHORTEN_SYSTEM } from './prompts';
import { redactContext } from './redact';
import { SarvamError, type SarvamClient } from './sarvam';
import { trimToX, xLength } from './xlength';

export const NUDGE_THRESHOLD = 0.7;

const LINE_MAX = 90;

export interface BrainOptions {
  /** Appended to both drafts on its own paragraph, e.g. hackathon tags. Counts towards X's limit. */
  suffix?: string;
}

/** Commit subject without "feat(ui):" and the trailing full stop. */
function plainSubject(subject: string): string {
  return subject.replace(/^\w+(\([^)]*\))?!?:\s+/, '').replace(/\.+$/, '').trim();
}

export function fallbackLine(ctx: ActivityContext): string {
  const subject = plainSubject(ctx.commits[0]?.subject ?? '');
  if (!subject) return 'You have been making progress here. Good time to post?';
  const before = 'You just finished "';
  const after = '". Good time to post?';
  return before + trimToX(subject, LINE_MAX - before.length - after.length) + after;
}

/** The model's line if it is fit to be spoken, else null. */
function cleanLine(raw: string): string | null {
  const line = raw.trim().replace(/^["'“]+|["'”]+$/g, '').trim();
  return line.length >= 10 && line.length <= LINE_MAX && line.endsWith('?') && !line.includes('\n') ? line : null;
}

function parseDrafts(raw: string): Drafts | null {
  try {
    const d = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, ''));
    if (typeof d?.x !== 'string' || !d.x.trim() || typeof d.linkedin !== 'string' || !d.linkedin.trim()) return null;
    const sourceCommits = Array.isArray(d.sourceCommits) ? d.sourceCommits.filter((h: unknown) => typeof h === 'string') : [];
    return { x: d.x.trim(), linkedin: d.linkedin.trim(), sourceCommits };
  } catch {
    return null;
  }
}

/** Keep only commits that exist, as their short hashes. */
function realCommits(hashes: string[], ctx: ActivityContext): string[] {
  const named = (c: { hash: string; shortHash: string }) =>
    hashes.some((h) => h.trim() === c.shortHash || (h.trim().length >= 7 && c.hash.startsWith(h.trim())));
  return ctx.commits.filter(named).map((c) => c.shortHash);
}

class Suffix {
  readonly #text: string;
  /** X characters left for the post itself. */
  readonly budget: number;
  constructor(suffix = '') {
    this.#text = suffix.trim() && `\n\n${suffix.trim()}`;
    this.budget = X_LIMIT - xLength(this.#text);
    if (this.budget < 100) throw new RangeError('The suffix is too long to leave room for a post on X');
  }
  add(text: string): string {
    return text + this.#text;
  }
}

export class SarvamBrain implements Brain {
  readonly isMock = false;
  readonly #client: SarvamClient;
  readonly #suffix: Suffix;

  constructor(client: SarvamClient, options: BrainOptions = {}) {
    this.#client = client;
    this.#suffix = new Suffix(options.suffix);
  }

  /** Throws SarvamError when Sarvam can't be reached. */
  async decide(raw: ActivityContext): Promise<Decision> {
    if (raw.trigger === 'forced') return { nudge: true, probability: 1 };
    const probability = await this.#client.yesNo({ state: contextForModel(redactContext(raw), 'small'), ...DECIDE });
    return { nudge: probability >= NUDGE_THRESHOLD, probability };
  }

  /** Never throws: falls back to a sentence built from the newest commit. */
  async line(raw: ActivityContext): Promise<string> {
    const ctx = redactContext(raw);
    try {
      const text = await this.#client.chat({
        system: LINE_SYSTEM,
        user: activityMessage(ctx, 'small'),
        maxTokens: 120,
        effort: 'none',
        timeoutMs: 12_000,
      });
      return cleanLine(text) ?? fallbackLine(ctx);
    } catch {
      return fallbackLine(ctx);
    }
  }

  async speak(line: string): Promise<Speech | null> {
    try {
      return await this.#client.tts(line);
    } catch {
      return null;
    }
  }

  /** Throws SarvamError; show its `friendly` text. */
  async draft(raw: ActivityContext): Promise<Drafts> {
    const ctx = redactContext(raw);
    // Models miss character limits, so aim a little under the real one.
    const system = DRAFT_SYSTEM.replace('{X_BUDGET}', String(this.#suffix.budget - 30));
    const ask = async () =>
      parseDrafts(
        await this.#client.chat({ system, user: activityMessage(ctx, 'full'), maxTokens: 4096, effort: 'low', schema: DRAFT_SCHEMA }),
      );
    const drafts = (await ask()) ?? (await ask());
    if (!drafts) throw new SarvamError('Sarvam chat: drafts were not valid JSON', 0, 'bad_output');
    return {
      x: this.#suffix.add(await this.#fitX(drafts.x)),
      linkedin: this.#suffix.add(drafts.linkedin),
      sourceCommits: realCommits(drafts.sourceCommits, ctx),
    };
  }

  async #fitX(text: string): Promise<string> {
    const budget = this.#suffix.budget;
    if (xLength(text) <= budget) return text;
    try {
      const shorter = await this.#client.chat({
        system: SHORTEN_SYSTEM,
        user: `Limit: ${budget - 30} characters.\n\nPost:\n${text}`,
        maxTokens: 1024,
        effort: 'none',
        timeoutMs: 20_000,
      });
      return trimToX(shorter, budget);
    } catch {
      return trimToX(text, budget);
    }
  }
}

/** Works offline and says so: every draft starts with "[sample]". */
export class MockBrain implements Brain {
  readonly isMock = true;
  readonly #suffix: Suffix;

  constructor(options: BrainOptions = {}) {
    this.#suffix = new Suffix(options.suffix);
  }

  async decide(ctx: ActivityContext): Promise<Decision> {
    const probability = ctx.trigger === 'forced' ? 1 : ctx.commits.length > 0 ? 0.9 : 0.4;
    return { nudge: probability >= NUDGE_THRESHOLD, probability };
  }

  async line(ctx: ActivityContext): Promise<string> {
    return fallbackLine(redactContext(ctx));
  }

  async speak(): Promise<Speech | null> {
    return null;
  }

  async draft(raw: ActivityContext): Promise<Drafts> {
    const ctx = redactContext(raw);
    const commits = ctx.commits.slice(0, 3);
    const newest = plainSubject(commits[0]?.subject ?? '') || 'work in progress, nothing committed yet';
    const rest = commits.slice(1).map((c) => plainSubject(c.subject)).filter(Boolean);
    const linkedin = [
      `[sample] Latest on ${ctx.projectName}: ${newest}.`,
      ...(rest.length ? [`Before that: ${rest.join('; ')}.`] : []),
      'This text was put together from commit messages without a model. Add a Sarvam key to get a real draft.',
    ].join('\n\n');
    return {
      x: this.#suffix.add(trimToX(`[sample] Latest on ${ctx.projectName}: ${newest}.`, this.#suffix.budget)),
      linkedin: this.#suffix.add(linkedin),
      sourceCommits: commits.map((c) => c.shortHash),
    };
  }
}
