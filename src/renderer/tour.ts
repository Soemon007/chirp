import type { Look } from '../shared/ipc';
import { keysLabel } from '../shared/prefs';
import type { Line } from '../shared/types';
import type { Mood } from './bird';
import { h, type Child } from './dom';

export interface Stop {
  title: string;
  body: string;
  /** What the penguin does meanwhile. */
  mood: Mood;
  temper?: 0 | 1 | 2 | 3;
  /** What it says: Roman letters for the bubble, Devanagari for the voice. */
  talks?: Line;
  /** Shows the red dot on the folder. */
  filming?: boolean;
  show(): Child;
}

const ASKS: Line = { text: '2 ghante, ek file. Kya toot gaya tha?', spoken: '2 घंटे, एक file। क्या टूट गया था?' };
const FED_UP: Line = { text: '14 commits, zero posts. Main penguin hoon, PR team nahi.', spoken: '14 commits, zero posts। मैं penguin हूँ, PR team नहीं।' };

const figure = (cls: string, ...kids: Child[]) => h('div', { class: `show ${cls}`, 'aria-hidden': 'true' }, ...kids);
const said = (text: string) => h('p', { class: 'line' }, text);

/** Every feature once, each acted out by the penguin instead of only described. */
export const STOPS = (look: Look, mac: boolean): Stop[] => [
  {
    title: 'I live in your project folder.',
    body: `Drop a folder on me and I nap in it, on your ${mac ? 'Dock' : 'taskbar'}. That folder is the only one I look into.`,
    mood: 'asleep', show: () => false,
  },
  {
    title: 'When something happens, I ask.',
    body: 'One question, after a long fight with one file, an undo or new results. Busy? Click Not now.',
    mood: 'idle', talks: ASKS,
    show: () => figure('asked', h('span', { class: 'evidence' }, 'alerts.ts, 2 h 14 min'), said(ASKS.text)),
  },
  {
    title: 'You answer out loud.',
    body: 'In Hindi, English or both, or pick Tamil or Marathi in the settings. You can type too. Your answers go into a build diary that stays on this computer.',
    mood: 'listening',
    show: () => figure('answered', h('div', { class: 'waves' }, ...Array.from({ length: 34 }, (_, i) => {
      const bar = h('i');
      bar.style.animationDelay = `${-((i * 137) % 900)}ms`;
      return bar;
    })), h('p', {}, '“Phone ka timezone le rahi thi, harbour ka nahi.”')),
  },
  {
    title: 'I can keep the footage too.',
    body: `Turn on instant replay. Then ${keysLabel(look.clipKeys, mac)} saves the last ${look.clipSeconds} seconds of your screen, after it happened. I cut your clips into a short like this one.`,
    mood: 'happy', filming: true,
    show: () => figure('filmed', h('video', { src: 'assets/tour.mp4', muted: true, loop: true, autoplay: !look.calm, playsInline: true })),
  },
  {
    title: 'I write the post from your words.',
    body: 'For X and LinkedIn, in Hinglish and English. You edit it and you press Post. I never post for you.',
    mood: 'thinking',
    show: () => figure('written', h('div', { class: 'chips' }, ...['X', 'LinkedIn', 'Hinglish', 'English'].map((t, i) => h('span', { class: i % 2 ? '' : 'on' }, t))),
      h('p', {}, 'Tide alert ek ghanta late aa raha tha. Do ghante baad dikha: app phone ka timezone le rahi thi, harbour ka nahi.')),
  },
  {
    title: 'Put it off, and I get pushier.',
    body: "Too much? Settings has a polite mode, and you choose how often I speak up.",
    mood: 'idle', temper: 3, talks: FED_UP,
    show: () => figure('asked', said(FED_UP.text)),
  },
  {
    title: "That's everything.",
    body: '', mood: 'happy',
    show: () => h('ul', { class: 'recap' },
      h('li', {}, h('b', {}, 'Click me'), ` or press ${keysLabel(look.tellKeys, mac)} to tell me something.`),
      h('li', {}, h('b', {}, 'Drag me'), ` along the ${mac ? 'Dock' : 'taskbar'} to move me.`),
      h('li', {}, h('b', {}, `My icon ${mac ? 'in the menu bar' : 'by the clock'}`), ' has the diary, Video studio, the settings and this tour.')),
  },
];
