import { fallbackLine, MockBrain } from '../core/brain';
import { fallbackQuestion } from '../core/moments';
import type { ActivityContext, DiaryEntry, Drafts, Language, Line, Moment, PostText } from '../shared/types';
import type { Nudge, Question } from './controller';

/** A made-up project, so the character can be seen without a key, a folder or any commits. */
const PROJECT = 'tidepool';

const COMMITS = ['Use the harbour\'s time zone', 'Set one alarm for the next tide', 'Measure battery use'];
const shortHash = (subject: string) => Buffer.from(subject).toString('hex').slice(-7);

/** What happens while the user builds, and what they might answer. */
const MOMENTS: { moment: Moment; answer: Record<Language, string> }[] = [
  {
    moment: { kind: 'struggle', file: 'src/alerts.ts', minutes: 134, subject: COMMITS[0]!, commit: shortHash(COMMITS[0]!) },
    answer: {
      hinglish: 'Alert ek ghanta late aa raha tha. Do ghante baad dikha ki app phone ka timezone le rahi thi, harbour ka nahi.',
      english: "The alert came an hour late. It took me two hours to see that the app used the phone's time zone and not the harbour's.",
    },
  },
  {
    moment: { kind: 'reverted', file: 'src/poll.ts', abandoned: 'Poll every minute', commit: shortHash(COMMITS[1]!) },
    answer: {
      hinglish: 'Har minute check karne se battery jaa rahi thi. Ab agla tide pehle se nikal ke bas ek alarm lagta hai.',
      english: 'Checking every minute ate the battery. Now it works out the next tide up front and sets a single alarm.',
    },
  },
  {
    moment: { kind: 'results', file: 'results/battery.json', metric: { name: 'battery per hour', before: '9%', after: '2%' } },
    answer: {
      hinglish: 'Bas polling hatayi. Itna fark ek hi cheez se aayega, yeh socha nahi tha.',
      english: "I only took the polling out. I didn't expect one thing to make that much difference.",
    },
  },
];
const LOGGED: Record<Language, string> = {
  hinglish: 'Socha tha tide ka data free milega. Teen API dekhe, sirf ek mein chhote harbour hain.',
  english: 'I thought tide data would be free. I looked at three APIs and only one has the small harbours.',
};

/** The nudges after that, once for each time the user says not now. */
const COUNTS = [8, 11, 14, 17];

const POSTS: Record<Language, PostText> = {
  hinglish: {
    x: '[sample] Tide alert ek ghanta late aa raha tha. Do ghante baad dikha: app phone ka timezone le rahi thi, harbour ka nahi. Har minute wali polling bhi hata di. Battery 9% se 2%.',
    linkedin: '[sample] Meri tide app ka alert ek ghanta late aa raha tha.\n\nDo ghante ek hi file mein lage. Phir dikha ki app phone ka timezone le rahi thi, harbour ka nahi.\n\nUsi chakkar mein har minute wali polling bhi hata di, battery jaa rahi thi. Ab agla tide pehle se nikal ke bas ek alarm lagta hai. Battery 9% se 2% per hour. Itna fark ek hi cheez se aayega, yeh socha nahi tha.',
  },
  english: {
    x: "[sample] My tide alert came an hour late. Two hours in, I saw the app was using the phone's time zone, not the harbour's. I also took out the check that ran every minute. Battery went from 9% to 2%.",
    linkedin: "[sample] My tide app sent its alert an hour late.\n\nThat was two hours in one file, until I saw that it used the phone's time zone and not the harbour's.\n\nWhile I was in there I took out the check that ran every minute, because it ate the battery. Now the app works out the next tide up front and sets a single alarm. Battery went from 9% to 2% an hour. I didn't expect one thing to make that much difference.",
  },
};

function context(): ActivityContext {
  const commits = [...COMMITS].reverse().map((subject) => ({
    hash: shortHash(subject).padEnd(40, '0'), shortHash: shortHash(subject), subject, body: '', date: '2026-12-25T10:00:00+05:30', filesChanged: 3, insertions: 84, deletions: 12,
  }));
  return {
    projectName: PROJECT, branch: 'main', trigger: 'commit', commits, uncommittedStat: '',
    changedFiles: ['src/alerts.ts', 'src/poll.ts', 'results/battery.json'], diffExcerpt: '', readmeExcerpt: 'Tide times for your harbour.',
  };
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const isSample = (answer: string) => [...MOMENTS.map((m) => m.answer), LOGGED].some((a) => Object.values(a).includes(answer));

/** Answers with the made-up project, or with the user's own words once they have typed some. */
class PreviewBrain extends MockBrain {
  constructor(private readonly suffix: string, private readonly answer: () => string) { super({ suffix }); }

  override async transcribe(): Promise<string> {
    await pause(1300);
    return this.answer();
  }

  override async draft(ctx: ActivityContext, diary: DiaryEntry[] = []): Promise<Drafts> {
    await pause(1600);
    if (diary.some((e) => !isSample(e.answer))) return super.draft(ctx, diary);
    const end = this.suffix && `\n\n${this.suffix}`;
    const post = (p: PostText): PostText => ({ x: p.x + end, linkedin: p.linkedin + end });
    return { posts: { hinglish: post(POSTS.hinglish), english: post(POSTS.english) }, sourceCommits: ctx.commits.slice(1).map((c) => c.shortHash) };
  }
}

/** Long enough to see it settle into the folder. */
const MOVE_IN_MS = 4200;
/** Long enough to decide about the replay too. */
const OFFER_MS = 14_000;
/** Long enough to see it asleep. */
const NAP_MS = 5000;
const AGAIN_MS = 4500;
const LAST = MOMENTS.length + COUNTS.length;

export interface Stage {
  language(): Language;
  /** Answers in the diary that no post has used. */
  waiting(): number;
  pushy(): boolean;
  nudge(n: Nudge): void;
  question(q: Question): void;
  asleep(): void;
}

/** Plays the whole story: the penguin moves into a folder, naps, wakes up to ask about three moments, then wants a post and gets pushier each time. */
export class Preview {
  /** The next thing to happen: first the moments, then the nudges. */
  private scene = 0;
  private asked: Record<Language, string> = LOGGED;
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly stage: Stage) {}

  brain(suffix: string): MockBrain { return new PreviewBrain(suffix, () => this.asked[this.stage.language()]); }
  recentWork(): ActivityContext { return context(); }

  /** It has been given a folder: let it settle, fall asleep, then wake up for the first time. */
  moveIn(offer = false) {
    this.scene = 0;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.stage.asleep(), offer ? OFFER_MS : MOVE_IN_MS); // going to sleep calls dismissed(), which sets the alarm
  }

  /** From the menu: skip the wait, or begin again once the story is over. */
  next() {
    if (this.scene >= LAST) this.scene = 0;
    this.play();
  }

  /** The user clicked the penguin. */
  tell() {
    clearTimeout(this.timer);
    this.asked = LOGGED;
    this.ask({ kind: 'logged' });
  }

  /** The bubble was closed. */
  dismissed() {
    clearTimeout(this.timer);
    if (this.scene < LAST) this.timer = setTimeout(() => this.play(), this.scene === 0 ? NAP_MS : AGAIN_MS);
  }

  /** A post was opened: the penguin is happy, and leaves the user alone until called. */
  posted() {
    clearTimeout(this.timer);
    this.scene = LAST;
  }

  stop() { clearTimeout(this.timer); }

  private ask(moment: Moment) {
    const language = this.stage.language();
    const line = fallbackQuestion(moment, language);
    // Silent when the user came to speak.
    this.stage.question({ moment, line: line.text, speech: null, ...(moment.kind === 'logged' ? {} : { standIn: this.voice(line) }) });
  }

  private voice = (line: Line) => ({ text: line.spoken, lang: this.stage.language() === 'hinglish' ? 'hi-IN' : 'en-IN' });

  private play() {
    clearTimeout(this.timer);
    const i = this.scene++;
    const now = MOMENTS[i];
    if (now) {
      this.asked = now.answer;
      return this.ask(now.moment);
    }
    const many = i - MOMENTS.length;
    const level = (this.stage.pushy() ? many : 0) as Nudge['level'];
    const ctx = context();
    const line = fallbackLine(ctx, { language: this.stage.language(), asked: level, unposted: COUNTS[many]!, moments: this.stage.waiting() });
    this.stage.nudge({ ctx, line: line.text, speech: null, standIn: this.voice(line), level });
  }
}
