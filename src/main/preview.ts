import type { ActivityContext, Drafts, Language, Line, PostText } from '../shared/types';
import type { Nudge } from './controller';

/** A made-up project, so the character can be seen without a key, a folder or any commits. */
const PROJECT = 'tidepool';

interface Scene { subject: string; commits: number; line: Record<Language, Line> }
const en = (text: string): Line => ({ text, spoken: text });

const SCENES: Scene[] = [
  {
    subject: 'Warn when the tide turns', commits: 3,
    line: { hinglish: { text: 'Tide alerts chal gaye! Post kar dein?', spoken: 'Tide alerts चल गए! Post कर दें?' }, english: en('Tide alerts work now. Want to post about it?') },
  },
  {
    subject: 'Add a dark mode', commits: 8,
    line: { hinglish: { text: 'Dark mode bhi ready. Ab toh ek post banta hai?', spoken: 'Dark mode भी ready। अब तो एक post बनता है?' }, english: en('Dark mode is done too. That deserves a post, right?') },
  },
  {
    subject: 'Remember the last harbour', commits: 14,
    line: { hinglish: { text: '14 commits, zero posts. Kisi ko batana hai ya secret mission hai?', spoken: '14 commits, zero posts। किसी को बताना है या secret mission है?' }, english: en('14 commits, zero posts. Is this a secret mission?') },
  },
  {
    subject: 'Show the next seven days', commits: 17,
    line: { hinglish: { text: '17 commits, zero posts. Main bird hoon, PR team nahi. Post kar do!', spoken: '17 commits, zero posts। मैं bird हूँ, PR team नहीं। Post कर दो!' }, english: en("17 commits, zero posts. I'm a bird, not your PR team. Post it!") },
  },
];

const POSTS: Record<Language, PostText> = {
  hinglish: {
    x: '[sample] Meri tide app ab khud bata deti hai ki paani kab badlega. Pehle har baar app khol ke check karna padta tha. Ab ek notification aata hai, aur bas.',
    linkedin: '[sample] Meri tide app ab khud bata deti hai ki paani kab badlega.\n\nPehle har baar app khol ke check karna padta tha. Ab app apne harbour ka time dekh ke pehle hi notification bhej deti hai.\n\nTimezone ne thoda pareshan kiya: alert ek ghanta late aa raha tha. Ab time harbour ke hisaab se lagta hai, phone ke hisaab se nahi.',
  },
  english: {
    x: '[sample] My tide app now tells you when the tide is about to turn. You used to have to open it and check. Now you get one notification, and that is it.',
    linkedin: '[sample] My tide app now tells you when the tide is about to turn.\n\nYou used to have to open it and check. Now it looks up your harbour and sends a notification ahead of time.\n\nTime zones got in the way for a while: the alert kept arriving an hour late. It now uses the harbour\'s time instead of the phone\'s.',
  },
};

function context(upTo: number): ActivityContext {
  const commits = SCENES.slice(0, upTo + 1).reverse().map(({ subject }) => {
    const hash = Buffer.from(subject).toString('hex').slice(-40);
    return { hash, shortHash: hash.slice(-7), subject, body: '', date: '2026-12-25T10:00:00+05:30', filesChanged: 3, insertions: 84, deletions: 12 };
  });
  return {
    projectName: PROJECT, branch: 'main', trigger: 'commit', commits, uncommittedStat: '',
    changedFiles: ['src/alerts.ts', 'src/theme.css', 'src/harbour.ts'], diffExcerpt: '', readmeExcerpt: 'Tide times for your harbour.',
  };
}

/** Long enough to see it settle into the folder. */
const MOVE_IN_MS = 4200;
/** Long enough to see it asleep. */
const NAP_MS = 5000;
const AGAIN_MS = 4500;

/** Plays the whole story: it moves into a folder, naps, wakes for a commit, and every time the bird is sent away it comes back pushier, four times in all. */
export class Preview {
  private scene = 0;
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly language: () => Language, private readonly show: (n: Nudge) => void, private readonly asleep: () => void) {}

  /** It has been given a folder: let it settle, fall asleep, then wake up for the first time. */
  moveIn() {
    this.scene = 0;
    clearTimeout(this.timer);
    this.timer = setTimeout(this.asleep, MOVE_IN_MS); // going to sleep calls dismissed(), which sets the alarm
  }

  /** Called from the menu bar or the shortcut: skip the wait, or begin again once the arc is over. */
  summon() {
    if (this.scene >= SCENES.length) this.scene = 0;
    this.play();
  }

  /** The bubble was closed without a post. */
  dismissed() { if (this.scene < SCENES.length) this.later(this.scene === 0 ? NAP_MS : AGAIN_MS); }

  /** A post was opened: the bird is happy, and the next call starts from the friendly line. */
  posted() { clearTimeout(this.timer); this.scene = SCENES.length; }

  stop() { clearTimeout(this.timer); }

  drafts(suffix: string): Drafts {
    const end = suffix && `\n\n${suffix}`;
    const post = (p: PostText): PostText => ({ x: p.x + end, linkedin: p.linkedin + end });
    const { commits } = context(0);
    return { posts: { hinglish: post(POSTS.hinglish), english: post(POSTS.english) }, sourceCommits: commits.map((c) => c.shortHash) };
  }

  private later(ms: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.play(), ms);
  }

  private play() {
    clearTimeout(this.timer);
    const i = this.scene;
    const scene = SCENES[i];
    if (!scene) return;
    this.scene++;
    const line = scene.line[this.language()];
    this.show({ ctx: context(i), line: line.text, speech: null, standIn: { text: line.spoken, lang: this.language() === 'hinglish' ? 'hi-IN' : 'en-IN' }, level: i as Nudge['level'] });
  }
}
