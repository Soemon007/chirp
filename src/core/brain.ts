import {
  pushiness, X_LIMIT,
  type ActivityContext, type Brain, type Decision, type DiaryEntry, type Drafts, type Hears, Language, type Line, type Moment, type PostText, type Recording, type Speech, type Tone,
} from '../shared/types';
import {
  activityMessage, contextForModel, DECIDE, DRAFT_SCHEMA, draftSystem, LINE_SCHEMA, lineMessage, lineSystem,
  momentForModel, questionSystem, SHORTEN_SYSTEM,
} from './prompts';
import { fallbackQuestion, plainSubject, redactEntry, redactMoment } from './moments';
import { redactContext } from './redact';
import { SarvamError, type SarvamClient } from './sarvam';
import { trimToX, xLength } from './xlength';

export const NUDGE_THRESHOLD = 0.7;

const LINE_MAX = 110;

export interface BrainOptions {
  /** Appended to both drafts on its own paragraph, e.g. hackathon tags. Counts towards X's limit. */
  suffix?: string;
}

/** Fits `subject` between the words around it, for the bubble and for the voice. */
function around(subject: string, text: [string, string], spoken: [string, string] = text): Line {
  const s = trimToX(subject, LINE_MAX - text[0].length - text[1].length);
  return { text: text[0] + s + text[1], spoken: spoken[0] + s + spoken[1] };
}
const same = (text: string): Line => ({ text, spoken: text });

/** What Chirp says when the model can't be used. */
export function fallbackLine(ctx: ActivityContext, tone: Tone): Line {
  const subject = plainSubject(ctx.commits[0]?.subject ?? '');
  const level = pushiness(tone.asked);
  const n = tone.unposted;

  const stories = tone.moments ?? 0;

  if (tone.language === 'english') {
    if (stories && level < 2) return same(`${stories === 1 ? 'One story' : `${stories} stories`} in your diary. Turn ${stories === 1 ? 'it' : 'them'} into a post?`);
    if (level >= 2 && n !== null && n > 1) {
      return same(level === 2 ? `${n} commits, zero posts. Is this a secret mission?` : `${n} commits, zero posts. I'm a penguin, not your PR team. Post it!`);
    }
    if (!subject) return same('You have been making progress here. Good time to post?');
    if (level === 0) return around(subject, ['You just finished "', '". Good time to post?']);
    if (level === 1) return around(subject, ['"', '" is done too. That deserves a post, right?']);
    return around(subject, ['"', '" won\'t go viral on its own. Post it!']);
  }

  if (stories && level < 2) {
    return stories === 1
      ? { text: 'Diary mein ek kahani hai. Post bana dein?', spoken: 'Diary में एक कहानी है। Post बना दें?' }
      : { text: `Diary mein ${stories} kahaniyan hain. Post bana dein?`, spoken: `Diary में ${stories} कहानियाँ हैं। Post बना दें?` };
  }
  if (level >= 2 && n !== null && n > 1) {
    return level === 2
      ? { text: `${n} commits, zero posts. Kisi ko batana hai ya nahi?`, spoken: `${n} commits, zero posts। किसी को बताना है या नहीं?` }
      : { text: `${n} commits, zero posts. Main penguin hoon, PR team nahi. Post kar do!`, spoken: `${n} commits, zero posts। मैं penguin हूँ, PR team नहीं। Post कर दो!` };
  }
  if (!subject) return { text: 'Kaam toh badhiya chal raha hai. Ek post kar dein?', spoken: 'काम तो बढ़िया चल रहा है। एक post कर दें?' };
  if (level === 0) return around(subject, ['"', '" ho gaya! Post kar dein?'], ['"', '" हो गया! Post कर दें?']);
  if (level === 1) return around(subject, ['"', '" bhi ho gaya. Ab toh ek post banta hai?'], ['"', '" भी हो गया। अब तो एक post बनता है?']);
  return around(subject, ['"', '" khud toh viral nahi hoga. Post kar do!'], ['"', '" खुद तो viral नहीं होगा। Post कर दो!']);
}

const DEVANAGARI = /[\u0900-\u097f]/;

/** The model's line if it is fit to be shown and spoken, else null. */
function parseLine(raw: string, facts: string, language: Language): Line | null {
  let d: any;
  try {
    d = JSON.parse(stripFence(raw));
  } catch {
    return null;
  }
  if (typeof d?.text !== 'string' || typeof d.spoken !== 'string') return null;
  const text = d.text.trim();
  const spoken = d.spoken.trim();
  if (text.length < 10 || text.length > LINE_MAX || spoken.length > LINE_MAX * 2 || /\n/.test(text) || !/[?!.]$/.test(text)) return null;
  // An invented "37 commits" would be a lie on screen.
  const known: string[] = facts.match(/\d+/g) ?? [];
  const used: string[] = text.match(/\d+/g) ?? [];
  if (used.some((n) => !known.includes(n))) return null;
  if (language === 'english') return same(text);
  return !DEVANAGARI.test(text) && DEVANAGARI.test(spoken) ? { text, spoken } : null;
}

const stripFence = (raw: string) => raw.trim().replace(/^```(?:json)?\s*|\s*```$/g, '');

type Written = PostText & { sourceCommits: string[] };

function parseDrafts(raw: string): Written | null {
  try {
    const d = JSON.parse(stripFence(raw));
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

  /** Never throws: falls back to a ready-made sentence. */
  async line(raw: ActivityContext, tone: Tone): Promise<Line> {
    const ctx = redactContext(raw);
    try {
      const reply = await this.#client.chat({
        system: lineSystem(tone),
        user: lineMessage(ctx, tone),
        maxTokens: 300,
        effort: 'none',
        schema: LINE_SCHEMA,
        timeoutMs: 12_000,
      });
      const facts = `${tone.unposted ?? ''} ${tone.asked} ${tone.moments ?? ''} ${ctx.commits.map((c) => c.subject).join(' ')}`;
      return parseLine(reply, facts, tone.language) ?? fallbackLine(ctx, tone);
    } catch {
      return fallbackLine(ctx, tone);
    }
  }

  async speak(line: Line, language: Language): Promise<Speech | null> {
    try {
      return await this.#client.tts(line.spoken, language === 'hinglish' ? 'hi-IN' : 'en-IN');
    } catch {
      return null;
    }
  }

  async ask(raw: Moment, project: string, language: Language): Promise<Line> {
    const moment = redactMoment(raw);
    const plain = fallbackQuestion(moment, language);
    if (moment.kind === 'logged') return plain; // Nothing to add, and the user is waiting.
    try {
      const facts = JSON.stringify(momentForModel(moment, project));
      const reply = await this.#client.chat({
        system: questionSystem(language), user: `The moment (JSON data):\n${facts}`,
        maxTokens: 300, effort: 'none', schema: LINE_SCHEMA, timeoutMs: 12_000,
      });
      const line = parseLine(reply, facts, language);
      return line && line.text.split('?').length === 2 ? line : plain;
    } catch {
      return plain;
    }
  }

  transcribe(recording: Recording, names: string[], hears: Hears = 'hindi'): Promise<string> {
    return this.#client.transcribe(recording, names, hears);
  }

  /** Writes both languages at once. Throws SarvamError only when neither worked; show its `friendly` text. */
  async draft(raw: ActivityContext, entries: DiaryEntry[] = []): Promise<Drafts> {
    const ctx = redactContext(raw);
    const diary = entries.map(redactEntry);
    const [hinglish, english] = await Promise.allSettled([this.#write(ctx, diary, 'hinglish'), this.#write(ctx, diary, 'english')]);
    if (hinglish.status === 'rejected' && english.status === 'rejected') throw hinglish.reason;
    const written = [hinglish, english].map((r) => (r.status === 'fulfilled' ? r.value : null));
    const post = (w: Written | null | undefined): PostText | null => (w ? { x: w.x, linkedin: w.linkedin } : null);
    return {
      posts: { hinglish: post(written[0]), english: post(written[1]) },
      sourceCommits: realCommits(written.flatMap((w) => w?.sourceCommits ?? []), ctx),
    };
  }

  async #write(ctx: ActivityContext, diary: DiaryEntry[], language: Language): Promise<Written> {
    // Models miss character limits, so aim a little under the real one.
    const system = draftSystem(language, this.#suffix.budget - 30);
    const ask = async () =>
      parseDrafts(
        await this.#client.chat({ system, user: activityMessage(ctx, 'full', diary), maxTokens: 4096, effort: 'low', schema: DRAFT_SCHEMA }),
      );
    const w = (await ask()) ?? (await ask());
    if (!w) throw new SarvamError('Sarvam chat: drafts were not valid JSON', 0, 'bad_output');
    return { ...w, x: this.#suffix.add(await this.#fitX(w.x)), linkedin: this.#suffix.add(w.linkedin) };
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

  async line(ctx: ActivityContext, tone: Tone): Promise<Line> {
    return fallbackLine(redactContext(ctx), tone);
  }

  async speak(): Promise<Speech | null> {
    return null;
  }

  async ask(moment: Moment, _project: string, language: Language): Promise<Line> {
    return fallbackQuestion(redactMoment(moment), language);
  }

  async transcribe(): Promise<string> {
    return '[sample] Yahan aapka jawab aayega. Awaaz ko text banane ke liye Sarvam key chahiye.';
  }

  async draft(raw: ActivityContext, entries: DiaryEntry[] = []): Promise<Drafts> {
    if (entries.length) return this.#fromDiary(redactContext(raw), entries.map(redactEntry));
    const ctx = redactContext(raw);
    const commits = ctx.commits.slice(0, 3);
    const newest = plainSubject(commits[0]?.subject ?? '') || 'work in progress, nothing committed yet';
    const rest = commits.slice(1).map((c) => plainSubject(c.subject)).filter(Boolean).join('; ');
    const write = (start: string, before: string, note: string): PostText => ({
      x: this.#suffix.add(trimToX(start, this.#suffix.budget)),
      linkedin: this.#suffix.add([start, ...(rest ? [`${before}: ${rest}.`] : []), note].join('\n\n')),
    });
    return {
      posts: {
        hinglish: write(`[sample] ${ctx.projectName} mein naya: ${newest}.`, 'Usse pehle',
          'Yeh text commit messages se bana hai, model ne nahi likha. Asli draft ke liye Sarvam key daalo.'),
        english: write(`[sample] Latest on ${ctx.projectName}: ${newest}.`, 'Before that',
          'This text was put together from commit messages without a model. Add a Sarvam key to get a real draft.'),
      },
      sourceCommits: commits.map((c) => c.shortHash),
    };
  }

  /** The user's answers as they are, one after the other. */
  #fromDiary(ctx: ActivityContext, diary: DiaryEntry[]): Drafts {
    const answers = diary.map((e) => e.answer.replace(/^\[sample\]\s*/, ''));
    const write = (note: string): PostText => ({
      x: this.#suffix.add(trimToX(`[sample] ${answers.at(-1)}`, this.#suffix.budget)),
      linkedin: this.#suffix.add([`[sample] ${answers[0]}`, ...answers.slice(1), note].join('\n\n')),
    });
    return {
      posts: {
        hinglish: write('Yeh aapke apne shabd hain, jaise diary mein hain. Sarvam key ke saath inse ek post banegi.'),
        english: write('These are your own words, straight from the diary. With a Sarvam key they become a post.'),
      },
      sourceCommits: realCommits(diary.flatMap((e) => e.commit ?? []), ctx),
    };
  }
}
