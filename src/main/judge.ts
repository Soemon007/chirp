import { fallbackLine, MockBrain } from '../core/brain';
import { evidence, fallbackQuestion } from '../core/moments';
import { DEMO_STAGES, type DemoStage, type DemoStageId, type DemoView } from '../shared/demo';
import { standInFor } from '../shared/ipc';
import type { ActivityContext, DiaryEntry, Drafts, Language, Line, Moment, PostText } from '../shared/types';
import type { Nudge, Question } from './controller';
import { Diary } from './diary';

/**
 * The demo for someone with two minutes and no key, Git or project: one made-up project on four different days.
 * The project, the answers and the posts are written by hand and marked as samples. The lines, the diary and the screens are Chirp's own.
 */
export const DEMO_PROJECT = 'tidepool';

type Both = Record<Language, string>;
interface Scene {
  day: number;
  title: string;
  story: string;
  /** How many of COMMITS exist by then. */
  commits: number;
  /** Chirp asks about this; without it, Chirp suggests a post. */
  moment?: Moment;
  answer?: Both;
  level: Nudge['level'];
  noticed?: string;
  posts: Record<Language, PostText>;
}

/** Oldest first. */
const COMMITS = [
  'Start Tidepool', 'Show tide times for one harbour', 'Add more harbours', 'Remember the last harbour', 'Send an alert before high tide',
  "Use the harbour's time zone", 'Measure battery use', 'Set one alarm for the next tide', 'Record the new battery numbers', 'Warn when the tide turns',
  'Add a dark mode', 'Work without a connection', 'Draw an app icon', 'Add install steps to the README',
];
const shortHash = (subject: string) => Buffer.from(subject).toString('hex').slice(-7);

const SCENES: Record<DemoStageId, Scene> = {
  started: {
    day: 1, title: 'Just started', story: 'The first version works, for one harbour.', commits: 2, level: 0, noticed: 'A commit worth sharing',
    posts: {
      hinglish: {
        x: '[sample] Naya project: Tidepool, jo batata hai ki harbour mein tide kab aayegi. Aaj pehla version chal gaya, sirf ek harbour ke saath.',
        linkedin: '[sample] Naya project shuru kiya: Tidepool. Yeh batata hai ki harbour mein tide kab aayegi.\n\nAaj pehla version chal gaya. Abhi sirf ek harbour hai, aur kuch nahi. Aage aur harbours jodne hain.',
      },
      english: {
        x: '[sample] New project: Tidepool, which tells you when the tide comes in at your harbour. The first version works today, for exactly one harbour.',
        linkedin: '[sample] I started a new project: Tidepool. It tells you when the tide comes in at your harbour.\n\nThe first version works today. It knows one harbour and nothing else. Next I want to add more.',
      },
    },
  },
  stuck: {
    day: 2, title: 'Stuck on a bug', story: 'Two hours in the same file, then a commit.', commits: 6, level: 0,
    moment: { kind: 'struggle', file: 'src/alerts.ts', minutes: 134, subject: COMMITS[5]!, commit: shortHash(COMMITS[5]!) },
    answer: {
      hinglish: 'Alert ek ghanta late aa raha tha. Do ghante baad dikha ki app phone ka timezone le rahi thi, harbour ka nahi.',
      english: "The alert came an hour late. It took me two hours to see that the app used the phone's time zone and not the harbour's.",
    },
    posts: {
      hinglish: {
        x: '[sample] Tide alert ek ghanta late aa raha tha. Do ghante ek hi file mein lage, phir dikha: app phone ka timezone le rahi thi, harbour ka nahi.',
        linkedin: '[sample] Meri tide app ka alert ek ghanta late aa raha tha.\n\nDo ghante ek hi file mein lage. Phir dikha ki app phone ka timezone le rahi thi, harbour ka nahi.\n\nAb har alert harbour ke time se chalta hai.',
      },
      english: {
        x: "[sample] My tide alert came an hour late. Two hours in one file, until I saw it: the app was using the phone's time zone, not the harbour's.",
        linkedin: "[sample] My tide app sent its alert an hour late.\n\nThat was two hours in one file, until I saw that it used the phone's time zone and not the harbour's.\n\nNow every alert runs on the harbour's time.",
      },
    },
  },
  results: {
    day: 4, title: 'Results are in', story: 'The numbers in a results file changed.', commits: 9, level: 0,
    moment: { kind: 'results', file: 'results/battery.json', metric: { name: 'battery per hour', before: '9%', after: '2%' } },
    answer: {
      hinglish: 'Har minute check karna band kiya. Ab agle tide ka bas ek alarm lagta hai. Itna fark ek hi cheez se aayega, yeh socha nahi tha.',
      english: "I stopped checking every minute. Now it sets a single alarm for the next tide. I didn't expect one thing to make that much difference.",
    },
    posts: {
      hinglish: {
        x: '[sample] Tidepool ki battery 9% se 2% per hour. Har minute check karna band kiya, ab agle tide ka bas ek alarm lagta hai. Itna fark socha nahi tha.',
        linkedin: '[sample] Tidepool har ghante 9% battery kha raha tha. Ab 2%.\n\nPehle app har minute check karti thi. Ab agle tide ka bas ek alarm lagta hai.\n\nItna fark ek hi cheez se aayega, yeh socha nahi tha.',
      },
      english: {
        x: "[sample] Tidepool's battery use went from 9% to 2% an hour. I stopped checking every minute and set one alarm for the next tide. I didn't expect that much.",
        linkedin: "[sample] Tidepool was eating 9% of the battery every hour. Now it's 2%.\n\nThe app used to check every minute. Now it sets a single alarm for the next tide.\n\nI didn't expect one thing to make that much difference.",
      },
    },
  },
  ready: {
    day: 5, title: 'Ready to ship', story: 'It is finished, and nobody has heard about it.', commits: 14, level: 3, noticed: '14 commits, no post yet',
    posts: {
      hinglish: {
        x: '[sample] Tidepool ready hai: tide se pehle alert, harbour ke time par. Raaste mein do ghante timezone bug ne khaaye, aur battery 9% se 2% hui.',
        linkedin: '[sample] Tidepool ready hai. Yeh tide aane se pehle alert bhejta hai, harbour ke time par.\n\nRaaste mein kya hua:\n\nAlert ek ghanta late aa raha tha. Do ghante baad dikha ki app phone ka timezone le rahi thi.\n\nHar minute check karne se battery jaa rahi thi. Ab bas ek alarm lagta hai: 9% se 2% per hour.',
      },
      english: {
        x: '[sample] Tidepool is ready: an alert before the tide, on harbour time. On the way, a time zone bug ate two hours and battery use went from 9% to 2%.',
        linkedin: "[sample] Tidepool is ready. It sends you an alert before the tide comes in, on the harbour's time.\n\nWhat happened on the way:\n\nThe alert came an hour late. It took me two hours to see that the app used the phone's time zone.\n\nChecking every minute ate the battery. Now it sets a single alarm: from 9% to 2% an hour.",
      },
    },
  },
};

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Newest first. */
const subjects = (scene: Scene) => COMMITS.slice(0, scene.commits).reverse();
const isSample = (answer: string) => Object.values(SCENES).some((s) => s.answer && Object.values(s.answer).includes(answer));

function context(scene: Scene): ActivityContext {
  return {
    projectName: DEMO_PROJECT, branch: 'main', trigger: 'commit', uncommittedStat: '', diffExcerpt: '', readmeExcerpt: 'Tide times for your harbour.',
    commits: subjects(scene).map((subject) => ({
      hash: shortHash(subject).padEnd(40, '0'), shortHash: shortHash(subject), subject, body: '', date: '', filesChanged: 3, insertions: 84, deletions: 12,
    })),
    changedFiles: scene.moment && 'file' in scene.moment ? [scene.moment.file] : ['src/tides.ts'],
  };
}

/** Gives the scene's own answer and post, or a post from the visitor's words once they have typed some. */
class SceneBrain extends MockBrain {
  constructor(private readonly suffix: string, private readonly scene: () => Scene, private readonly language: () => Language) { super({ suffix }); }

  override async transcribe(): Promise<string> {
    await pause(1300);
    return this.scene().answer?.[this.language()] ?? '';
  }

  override async draft(ctx: ActivityContext, diary: DiaryEntry[] = []): Promise<Drafts> {
    await pause(1200);
    if (diary.some((e) => !isSample(e.answer))) return super.draft(ctx, diary);
    const scene = this.scene();
    const end = this.suffix && `\n\n${this.suffix}`;
    const post = (p: PostText): PostText => ({ x: p.x + end, linkedin: p.linkedin + end });
    return { posts: { hinglish: post(scene.posts.hinglish), english: post(scene.posts.english) }, sourceCommits: ctx.commits.slice(0, 1).map((c) => c.shortHash) };
  }
}

/** One visit. Nothing in it touches the user's folder, diary, key or settings. */
export class JudgeDemo {
  diary = new Diary();
  readonly brain: MockBrain;
  private at: DemoStageId | null = null;
  private readonly seen = new Set<DemoStageId>();

  constructor(public language: Language, suffix: string) {
    this.brain = new SceneBrain(suffix, () => this.scene, () => this.language);
  }

  private get scene(): Scene { return SCENES[this.at ?? 'started']; }

  /** Where the visitor is, for the top of every bubble. Null while they choose. */
  get label(): string | null { return this.at && `Day ${this.scene.day} · ${this.scene.title}`; }

  view(): DemoView { return { stages: DEMO_STAGES.map((id) => this.stage(id)), language: this.language }; }

  private stage(id: DemoStageId): DemoStage {
    const s = SCENES[id];
    return {
      id, day: s.day, title: s.title, story: s.story, noticed: s.moment ? evidence(s.moment) : s.noticed!, total: s.commits, seen: this.seen.has(id),
      commits: subjects(s).slice(0, 3).map((subject) => ({ shortHash: shortHash(subject), subject })),
    };
  }

  /** Back to choosing. */
  leave() { this.at = null; }

  /** Goes to that day, with a diary of what was said on the days before it. */
  enter(id: DemoStageId): DemoStage {
    this.at = id;
    this.diary = new Diary();
    for (const earlier of DEMO_STAGES.slice(0, DEMO_STAGES.indexOf(id))) {
      const { moment, answer } = SCENES[earlier];
      if (!moment || !answer) continue;
      this.diary.add({ kind: moment.kind, evidence: evidence(moment), question: fallbackQuestion(moment, this.language).text,
        answer: answer[this.language], commit: 'commit' in moment ? moment.commit : null });
    }
    return this.stage(id);
  }

  recentWork(): ActivityContext { return context(this.scene); }

  /** What Chirp does on that day. Null before one is chosen. */
  play(): { question: Question } | { nudge: Nudge } | null {
    if (!this.at) return null;
    this.seen.add(this.at);
    const { scene, language } = this;
    const voice = (line: Line) => ({ line: line.text, speech: null, standIn: standInFor(line.spoken, language) });
    if (scene.moment) return { question: { moment: scene.moment, sample: true, ...voice(fallbackQuestion(scene.moment, language)) } };
    const ctx = context(scene);
    const line = fallbackLine(ctx, { language, asked: scene.level, unposted: scene.commits, moments: this.diary.waiting().length });
    return { nudge: { ctx, level: scene.level, ...voice(line) } };
  }
}
