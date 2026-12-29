import { clipUrl, standInFor, type NestView, type StandInVoice, type UiState } from '../shared/ipc';
import type { Clip, DiaryEntry, Hears, Language, Platform, PostText, Speech } from '../shared/types';
import { DEFAULTS, keysLabel } from '../shared/prefs';
import { X_LIMIT } from '../shared/types';
import { xLength } from '../core/xlength';
import { Bird, type Mood } from './bird';
import { Shape } from './shape';
import { h, type Child, type Props } from './dom';
import { icon } from '../shared/icons';
import { MAX_SECONDS, Recorder } from './recorder';
import { STOPS } from './tour';
import { categories, tones, type PostRequest } from '../posts/types';

const NAME: Record<Platform, string> = { x: 'X', linkedin: 'LinkedIn' };
const LIMIT: Record<Platform, number> = { x: X_LIMIT, linkedin: 3000 };
const HEARS: Record<Hears, string> = { hindi: 'Hindi, English or both', tamil: 'Tamil, English or both', marathi: 'Marathi, English or both' };
const LANGUAGE: Record<Language, string> = { hinglish: 'Hinglish', english: 'English' };
const isMac = navigator.userAgent.includes('Macintosh');
const PASTE = isMac ? 'Cmd+V' : 'Ctrl+V';

const bubble = document.getElementById('bubble')!;
const bird = new Bird(document.getElementById('bird')!);
const shape = new Shape(bubble);
document.documentElement.toggleAttribute('data-mac', isMac);
const perch = document.getElementById('perch')!;
const dot = document.getElementById('dot') as HTMLButtonElement;
const mute = document.getElementById('mute') as HTMLButtonElement;
const chirp = window.chirp;
let nest: NestView = { name: null, nap: false, sink: 0, replay: 'off', look: DEFAULTS, pose: false, glass: false, demo: null };

const button = (label: string, cls: string, onclick: () => void, props: Props = {}) =>
  h('button', { type: 'button', class: cls, onclick, ...props }, label);

const hotkey = () => keysLabel(nest.look.tellKeys, isMac);

const sample = (mock: boolean) =>
  mock && h('span', { class: 'sample', title: 'Running without Sarvam. Everything here is sample text.' }, 'sample');

const closeButton = () => {
  const b = button('', 'close', () => chirp.send({ type: 'close' }), { 'aria-label': 'Close' });
  b.append(icon('close'));
  return b;
};

// ---- clips -------------------------------------------------------------

/** A silent loop of the clip. It can be dragged out of the bubble like a file. */
function player(clip: Clip, cls = ''): HTMLElement {
  const video = h('video', { src: clipUrl(clip.file), poster: clip.poster, muted: true, loop: true, autoplay: true, playsInline: true, draggable: false });
  return h('div', { class: `clip ${cls}`, draggable: true, title: 'Drag it into a post', ondragstart: (e: DragEvent) => { e.preventDefault(); chirp.send({ type: 'clip-drag', file: clip.file }); } }, video);
}
const inFolder = (clip: Clip) => button(isMac ? 'Show in Finder' : 'Show in folder', 'link', () => chirp.send({ type: 'clip-show', file: clip.file }));
const seconds = (clip: Clip) => `${Math.max(1, Math.round(clip.seconds))} seconds`;

// ---- views -------------------------------------------------------------

type View<V extends UiState['view']> = Extract<UiState, { view: V }>;

function nudge(s: View<'nudge'>): Child[] {
  const line = h('p', { class: 'line', role: 'status', 'aria-label': s.line });
  s.line.split(/\s+/).forEach((word, i) => {
    const w = h('span', { class: 'word', 'aria-hidden': 'true' }, word);
    w.style.animationDelay = `${220 + i * 45}ms`;
    line.append(w, ' ');
  });
  const pick = (platform: Platform) =>
    button(NAME[platform], 'primary', () => chirp.send({ type: 'choose', platform }), { 'aria-label': `Draft a post for ${NAME[platform]}` });
  return [
    sample(s.mock),
    line,
    h('div', { class: 'row' },
      h('span', { class: 'quiet lead' }, 'Post on'), pick('x'), pick('linkedin'),
      h('span', { class: 'gap' }),
      button('Not now', 'plain', () => chirp.send({ type: 'not-now' }))),
  ];
}

// ---- one question ------------------------------------------------------

const micButton = (label: string, cls: string, onclick: () => void) => {
  const b = button('', `${cls} mic`, onclick);
  b.append(icon('mic'), label);
  return b;
};

/** What the user has done with the question so far. It survives news about the same question. */
let reply: { id: number; typing: boolean; text: string; problem: string | null; recorder: Recorder | null; starting: boolean } | null = null;
let lastAsk: View<'ask'> | null = null;

function stopListening() {
  reply?.recorder?.cancel();
  if (reply) reply.recorder = null;
}

/** Draws the question again after something changed on this side only. */
const again = () => { if (current === 'ask' && lastAsk) render({ ...lastAsk, heard: undefined, problem: undefined, canRetry: undefined, phase: lastAsk.phase === 'hearing' ? 'heard' : lastAsk.phase }); };

async function listen() {
  const mine = reply;
  if (!mine || mine.recorder || mine.starting) return;
  bird.hush(); // or it would hear itself
  mine.starting = true;
  mine.problem = null;
  try {
    if (!(await chirp.microphone())) throw new Error('denied');
    const recorder = await Recorder.start();
    if (reply !== mine || current !== 'ask') return recorder.cancel();
    mine.recorder = recorder;
  } catch {
    mine.typing = true;
    mine.problem = isMac ? "I can't hear you. Allow Chirp in System Settings, Privacy & Security, Microphone. You can also type." : "I can't reach a microphone. You can type instead.";
  } finally {
    mine.starting = false;
  }
  if (reply === mine) again();
}

async function finish() {
  const recorder = reply?.recorder;
  if (!recorder || !reply) return;
  const mine = reply;
  if (recorder.seconds < 0.6) { stopListening(); return again(); }
  mine.recorder = null;
  try {
    chirp.send({ type: 'answer-audio', bytes: await recorder.stop(), mimeType: 'audio/wav' });
  } catch {
    mine.typing = true;
    mine.problem = "That recording didn't work. Say it again, or type it.";
    again();
  }
}

/** Bars that follow the voice, newest on the right. */
function waves(recorder: Recorder): HTMLElement[] {
  const bars = Array.from({ length: 34 }, () => h('i'));
  const clock = h('span', { class: 'clock', role: 'timer' }, '0:00');
  const heights = bars.map(() => 0);
  let last = 0;
  const tick = (t: number) => {
    if (reply?.recorder !== recorder) return;
    if (t - last > 55) {
      last = t;
      heights.push(recorder.level());
      heights.shift();
      bars.forEach((b, i) => { b.style.transform = `scaleY(${(0.1 + 0.9 * heights[i]!).toFixed(3)})`; });
      const s = Math.floor(recorder.seconds);
      clock.textContent = `0:${String(s).padStart(2, '0')}`;
      clock.classList.toggle('ending', s >= MAX_SECONDS - 5);
      if (recorder.seconds >= MAX_SECONDS) return void finish();
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return [h('div', { class: 'waves', 'aria-hidden': 'true' }, ...bars), clock];
}

function ask(s: View<'ask'>): Child[] {
  if (reply?.id !== s.id) {
    stopListening();
    reply = { id: s.id, typing: false, text: '', problem: null, recorder: null, starting: false };
  }
  lastAsk = s;
  const mine = reply;
  if (s.phase === 'heard') mine.typing = true;
  if (s.heard) mine.text = [mine.text.trim(), s.heard].filter(Boolean).join(' ');
  const problem = s.problem ?? mine.problem;
  const top = [
    h('div', { class: 'row head' }, s.evidence && h('span', { class: 'evidence' }, s.evidence), sample(s.mock), h('span', { class: 'gap' }), closeButton()),
    h('p', { class: 'line', role: 'status' }, s.line),
    s.clip && h('div', { class: 'picture' }, player(s.clip), h('div', { class: 'about' }, h('span', {}, `The last ${seconds(s.clip)} of your screen.`),
      h('div', { class: 'row' }, button('Delete clip', 'link', () => chirp.send({ type: 'clip-remove' }))))),
  ];

  if (mine.recorder) {
    afterMount = () => bubble.querySelector<HTMLElement>('button.primary')?.focus();
    return [...top, h('div', { class: 'row listening' }, ...waves(mine.recorder)),
      h('div', { class: 'row foot' }, h('span', { class: 'hint' }, HEARS[nest.look.hears]), h('span', { class: 'gap' }),
        button('Cancel', 'plain', () => { stopListening(); again(); }), button('Done', 'primary', () => void finish()))];
  }
  if (s.phase === 'hearing') {
    return [...top, h('div', { class: 'row hearing', role: 'status' }, h('div', { class: 'dots', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), 'Writing down what you said')];
  }
  if (mine.typing) {
    const area = h('textarea', { id: 'answer', 'aria-label': 'Your answer', placeholder: 'In your own words. Rough is good.', spellcheck: false, value: mine.text });
    const save = button('Save', 'primary', () => { if (area.value.trim()) { mine.text = area.value; chirp.send({ type: 'answer', text: area.value }); } });
    const grow = () => {
      mine.text = area.value;
      save.disabled = !area.value.trim();
      area.style.height = 'auto';
      area.style.height = `${area.scrollHeight + 4}px`;
    };
    area.oninput = grow;
    area.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); save.click(); } };
    afterMount = () => { grow(); area.focus({ preventScroll: true }); area.setSelectionRange(area.value.length, area.value.length); };
    return [...top, area,
      problem && h('p', { class: 'problem', role: 'alert' }, problem),
      s.sample && s.heard && h('p', { class: 'hint note' }, 'This answer was written for the demo. Change it to your own words and see them in the post.'),
      s.pretend && !s.sample && s.heard && h('p', { class: 'hint note' }, "The preview can't turn speech into text, so this answer is made up. Change it to your own words and see them in the post."),
      h('div', { class: 'row foot' }, !s.sample && micButton(mine.text ? 'Say more' : 'Speak', 'secondary', () => void listen()),
        s.canRetry && button('Try again', 'secondary', () => chirp.send({ type: 'hear-again' })), h('span', { class: 'gap' }), save)];
  }
  if (s.logged) afterMount = () => bubble.querySelector<HTMLElement>('button.primary')?.focus();
  return [...top,
    h('div', { class: 'row' }, s.sample ? button('Use a sample answer', 'primary', () => chirp.send({ type: 'answer-sample' })) : micButton('Speak', 'primary', () => void listen()),
      button('Type', 'secondary', () => { mine.typing = true; chirp.send({ type: 'typing' }); again(); }),
      h('span', { class: 'gap' }), button('Not now', 'plain', () => chirp.send({ type: 'not-now' }))),
    s.logged && s.waiting > 0 && h('div', { class: 'row links' },
      button('Write a post', 'link', () => chirp.send({ type: 'write-post' })), button('Open diary', 'link', () => chirp.send({ type: 'open-diary' }))),
  ];
}

function saved(s: View<'saved'>): Child[] {
  return [
    h('div', { class: 'row head' }, h('p', { class: 'title', role: 'status' }, s.line), h('span', { class: 'gap' }), closeButton()),
    h('div', { class: 'row foot' }, button('Write a post', 'primary', () => chirp.send({ type: 'write-post' })),
      button('Open diary', 'secondary', () => chirp.send({ type: 'open-diary' })), h('span', { class: 'gap' }), button('Later', 'plain', () => chirp.send({ type: 'close' }))),
  ];
}

const day = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short' });
const clockTime = new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' });
function when(iso: string): string {
  const at = new Date(iso);
  return `${at.toDateString() === new Date().toDateString() ? 'Today' : day.format(at)}, ${clockTime.format(at)}`;
}

/** The still first; it only plays when asked, so a long diary stays calm. */
function reelRow(clip: Clip): HTMLElement {
  const play = h('button', { type: 'button', class: 'thumb', 'aria-label': 'Play the clip', onclick: () => { row.classList.add('big'); play.replaceWith(player(clip)); } }, h('img', { src: clip.poster, alt: '' }));
  const row = h('div', { class: 'picture' }, play, h('div', { class: 'about' }, h('span', {}, `${seconds(clip)} of your screen`), h('div', { class: 'row' }, inFolder(clip))));
  return row;
}

function diary(s: View<'diary'>): Child[] {
  const entry = (e: DiaryEntry) => {
    const remove = button('Delete', 'link quiet', () => {
      if (remove.dataset.sure) return chirp.send({ type: 'forget', id: e.id });
      remove.dataset.sure = 'yes';
      remove.textContent = 'Delete for good?';
      remove.onblur = () => { delete remove.dataset.sure; remove.textContent = 'Delete'; };
    });
    return h('li', { class: `entry ${e.kind}` },
      h('div', { class: 'row' }, h('span', { class: 'quiet when' }, when(e.at)), e.evidence && h('span', { class: 'evidence', title: e.evidence }, e.evidence), h('span', { class: 'gap' }),
        e.postedAt ? h('span', { class: 'quiet' }, 'posted') : false, remove),
      e.question && h('p', { class: 'quiet asked' }, e.question),
      e.answer && h('p', { class: 'answer' }, e.answer),
      e.clip && reelRow(e.clip));
  };
  return [
    h('div', { class: 'row head' }, h('p', { class: 'title' }, 'Build diary'), h('span', { class: 'gap' }), closeButton()),
    s.entries.length ? h('ul', { class: 'entries', tabIndex: 0, 'aria-label': 'Entries, newest first' }, ...s.entries.map(entry))
      : h('p', { class: 'body' }, "Nothing yet. I'll ask when something happens, or click me to tell me yourself."),
    h('div', { class: 'row foot' }, h('span', { class: 'hint' }, s.clips ? 'Only on this computer.' : 'Kept on this computer, outside your project.'), h('span', { class: 'gap' }),
      s.clips > 0 && button('Make a short', 'secondary', () => chirp.send({ type: 'make-short' })),
      s.waiting > 0 && button('Write a post', 'primary', () => chirp.send({ type: 'write-post' }))),
  ];
}

function replay(s: View<'replay'>): Child[] {
  const top = (text: string) => h('div', { class: 'row head' }, h('p', { class: 'title', role: 'status' }, text), h('span', { class: 'gap' }), closeButton());
  if (s.state === 'on') {
    return [top(`I've got the last ${nest.look.clipSeconds} seconds.`), h('p', { class: 'body' }, `Press ${keysLabel(nest.look.clipKeys, isMac)} when something breaks or finally works, and I'll save them. Click the red dot on my folder to pause.`)];
  }
  if (s.state === 'blocked') {
    return [top('macOS wants your OK first.'), h('p', { class: 'body' }, 'Turn on Chirp under Screen & System Audio Recording, then quit and reopen me. I never record sound.'),
      h('div', { class: 'row foot' }, button('Open settings', 'primary', () => chirp.send({ type: 'open-privacy' })))];
  }
  return [top(`Shall I keep the last ${nest.look.clipSeconds} seconds of your screen?`),
    h('p', { class: 'body' }, 'Then you can save a moment after it happened. Everything older is forgotten, and clips stay on this computer.'),
    h('div', { class: 'row foot' }, button('Turn on', 'primary', () => chirp.send({ type: 'replay-on' })), h('span', { class: 'gap' }), button('Not now', 'plain', () => chirp.send({ type: 'close' })))];
}

function filming(s: View<'filming'>): Child[] {
  const bar = h('progress', { max: 1, value: s.part, 'aria-label': 'Making your short' });
  return [h('div', { class: 'row head' }, h('p', { class: 'title', role: 'status' }, 'Cutting your short'), h('span', { class: 'gap' }), closeButton()),
    bar, h('p', { class: 'hint' }, "You can close this. I'll come back when it's done.")];
}

function short(s: View<'short'>): Child[] {
  return [
    h('div', { class: 'row head' }, h('p', { class: 'title', role: 'status' }, `Your short: ${seconds(s.clip)}, ${s.moments} ${s.moments === 1 ? 'moment' : 'moments'}.`), h('span', { class: 'gap' }), closeButton()),
    player(s.clip, 'upright'),
    h('p', { class: 'hint note' }, 'Watch it to the end first. Your screen may show keys or private chats.'),
    h('div', { class: 'row foot' }, button('Write a post', 'primary', () => chirp.send({ type: 'write-post' })), h('span', { class: 'gap' }), inFolder(s.clip)),
  ];
}

function drafting(s: View<'drafting'>): Child[] {
  return [
    h('div', { class: 'row head' }, h('p', { class: 'title', role: 'status' }, `Writing it up for ${NAME[s.platform]}`), h('span', { class: 'gap' }), sample(s.mock), closeButton()),
    h('div', { class: 'scribble', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')),
  ];
}

/** Edits, and where the user was, survive tab switches, picture changes and coming back from "opened". */
let edits: { source: string; posts: Record<Language, PostText | null>; platform: Platform; language: Language } | null = null;
let pictureOpen = false;

/** A row of choices where one is on. Arrow keys move between them. */
function segmented<T extends string>(label: string, options: readonly (readonly [T, string, boolean])[], onpick: (v: T) => void) {
  const tabs = options.map(([value, name, enabled]) =>
    button(name, 'tab', () => onpick(value), { role: 'tab', 'aria-controls': 'post', disabled: !enabled, title: enabled ? '' : `The ${name} draft could not be written` }));
  const el = h('div', { class: 'tabs', role: 'tablist', 'aria-label': label }, ...tabs);
  el.onkeydown = (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const next = tabs.find((t) => t !== document.activeElement && !t.disabled);
    next?.click();
    next?.focus();
  };
  const set = (v: T) => tabs.forEach((t, i) => {
    const on = options[i]![0] === v;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
  });
  return { el, set };
}

function picturePart(s: View<'draft'>): HTMLElement {
  const row = (...kids: Child[]) => h('div', { class: 'picture' }, ...kids);
  const list = () => chirp.send({ type: 'picture-list' });
  if (s.choices) {
    return h('div', { class: 'picker' },
      h('div', { class: 'row' }, h('span', { class: 'label' }, s.choices.length ? 'Pick a window' : isMac ? 'Allow Chirp in System Settings, Privacy, Screen Recording' : 'No windows found'), h('span', { class: 'gap' }),
        button('Cancel', 'link', () => chirp.send({ type: 'picture-cancel' }))),
      h('div', { class: 'windows' }, ...s.choices.map((c) =>
        h('button', { type: 'button', class: 'window', title: c.name, onclick: () => chirp.send({ type: 'picture-pick', id: c.id }) },
          h('img', { src: c.preview, alt: '' }), h('span', {}, c.name)))));
  }
  if (!s.picture) return row(h('span', { class: 'quiet' }, 'No picture'), button('Add a screenshot', 'link', list));
  const img = h('img', { src: s.picture.preview, alt: 'Screenshot for your post' });
  const zoom = h('button', { type: 'button', class: 'thumb', 'aria-label': 'Make the screenshot bigger', onclick: () => {
    pictureOpen = !pictureOpen;
    el.classList.toggle('big', pictureOpen);
  } }, img);
  const el = row(zoom, h('div', { class: 'about' },
    h('span', {}, 'Check it for anything private.'),
    h('div', { class: 'row' }, button('Change', 'link', list), button('Remove', 'link', () => chirp.send({ type: 'picture-remove' })))));
  el.classList.toggle('big', pictureOpen);
  return el;
}

function postScope(s: View<'post-scope'>): Child[] {
  const previous = s.request;
  const select = (label: string, values: [string, string][], current: string) => {
    const control = h('select', { 'aria-label': label }, ...values.map(([value, name]) => h('option', { value }, name)));
    control.value = current;
    return control;
  };
  const category = select('Post category', Object.entries(categories), previous?.category ?? 'build_update');
  const aspect = select('Project aspect', [['', 'Any aspect'], ...s.options.aspects.map(({ id, name }): [string, string] => [id, name])], previous?.aspectId ?? '');
  const event = select('Development event', [['', 'Suggest a story'], ...s.options.events.map(({ id, title }): [string, string] => [id, title])], previous?.eventId ?? '');
  const platform = select('Platform', [['x', 'X'], ['linkedin', 'LinkedIn']], s.platform);
  const language = select('Language', [['english', 'English'], ['hinglish', 'Hinglish']], s.language);
  const tone = select('Writing style', tones.map((name): [string, string] => [name, name[0]!.toUpperCase() + name.slice(1).replaceAll('_', ' ')]), previous?.tone ?? 'personal_technical');
  const from = h('input', { type: 'date', value: previous?.from ?? '', 'aria-label': 'Start date, inclusive' });
  const to = h('input', { type: 'date', value: previous?.to ?? '', 'aria-label': 'End date, exclusive' });
  const link = h('input', { type: 'url', value: previous?.link ?? '', placeholder: 'Public HTTPS link', 'aria-label': 'Optional approved public link' });
  const context = h('textarea', { rows: 2, maxLength: 4000, placeholder: s.clarify ? 'Your answer' : 'Earlier milestones or other context',
    'aria-label': 'Optional developer context' }, previous?.context ?? '');
  const field = (label: string, input: HTMLElement) => h('label', { class: 'post-field' }, h('span', {}, label), input);
  const period = h('div', { class: 'post-grid' }, field('From', from), field('Before', to));
  const aspectField = field('Aspect', aspect);
  const eventField = field('Story', event);
  const adjust = () => {
    period.hidden = category.value !== 'build_update';
    aspectField.hidden = category.value !== 'technical_deep_dive';
    eventField.hidden = category.value === 'full_project' || category.value === 'build_update';
  };
  category.onchange = adjust;
  adjust();
  const submit = (skip: boolean) => chirp.send({ type: 'post-generate', skip, request: {
    category: category.value as PostRequest['category'], platform: platform.value as Platform, language: language.value as Language,
    tone: tone.value as PostRequest['tone'], aspectId: aspectField.hidden ? undefined : aspect.value,
    eventId: eventField.hidden ? undefined : event.value, from: period.hidden ? undefined : from.value,
    to: period.hidden ? undefined : to.value, link: link.value, context: skip ? undefined : context.value,
  } });
  return [
    h('div', { class: 'row head' }, h('p', { class: 'title' }, 'Write a post'), sample(s.mock), h('span', { class: 'gap' }), closeButton()),
    !s.options.available && h('p', { class: 'body' }, 'Project memory is off for this folder.'),
    s.message && h('p', { class: 'body', role: 'status' }, s.message),
    s.options.available && s.options.saved.length > 0 && h('details', { class: 'post-evidence' }, h('summary', {}, 'Saved drafts'),
      h('div', { class: 'post-fields' }, ...s.options.saved.map((item) =>
        button(item.title, 'link', () => chirp.send({ type: 'post-resume', id: item.id }))))),
    s.options.available && h('div', { class: 'post-fields' }, h('div', { class: 'post-grid' }, field('Category', category), field('Writing style', tone)), aspectField, eventField, period,
      h('div', { class: 'post-grid' }, field('Platform', platform), field('Language', language)),
      field('Approved link', link), field(s.clarify ? 'Your answer' : 'Context', context)),
    h('div', { class: 'row foot' },
      s.options.available && button(s.clarify ? 'Use answer' : 'Draft from memory', 'primary', () => submit(false)),
      s.clarify && button('Skip question', 'secondary', () => submit(true)),
      button('Quick draft', s.options.available ? 'link' : 'primary', () => chirp.send({ type: 'post-quick', platform: platform.value as Platform }))),
  ];
}

function draft(s: View<'draft'>, wasDraft: boolean): Child[] {
  const source = JSON.stringify(s.drafts);
  const written = (l: Language) => s.drafts.posts[l] !== null;
  if (edits?.source !== source) {
    const other: Language = s.language === 'hinglish' ? 'english' : 'hinglish';
    edits = { source, posts: structuredClone(s.drafts.posts), platform: s.platform, language: written(s.language) ? s.language : other };
    pictureOpen = false;
  } else if (!wasDraft) edits.platform = s.platform;
  const at = edits;

  const area = h('textarea', { id: 'post', 'aria-describedby': 'count' });
  const count = h('span', { id: 'count', class: 'count' });
  const open = button('', 'primary', () => {
    if (!open.disabled) chirp.send({ type: 'open', platform: at.platform, text: area.value });
  });
  const go = (change: () => void) => { change(); select(); area.focus({ preventScroll: true }); };
  const variant = (platform: Platform, language: Language) => chirp.send({ type: 'post-variant', platform, language });
  const platforms = segmented<Platform>('Where to post', [['x', 'X', true], ['linkedin', 'LinkedIn', true]], (p) => {
    if (s.grounded) { if (p !== s.platform) variant(p, s.language); }
    else go(() => { at.platform = p; });
  });
  const languages = segmented<Language>('Language', [['hinglish', 'Hinglish', !!s.grounded || written('hinglish')], ['english', 'English', !!s.grounded || written('english')]], (l) => {
    if (s.grounded) { if (l !== s.language) variant(s.platform, l); }
    else go(() => { at.language = l; });
  });

  const measure = () => {
    const n = at.platform === 'x' ? xLength(area.value) : area.value.length;
    const over = n - LIMIT[at.platform];
    count.textContent = over > 0 ? `${over} over the limit` : `${n.toLocaleString('en')} / ${LIMIT[at.platform].toLocaleString('en')}`;
    count.classList.toggle('over', over > 0);
    open.disabled = over > 0 || !area.value.trim();
    area.style.height = 'auto';
    area.style.height = `${area.scrollHeight + 4}px`;
  };
  const select = () => {
    platforms.set(at.platform);
    languages.set(at.language);
    area.value = at.posts[at.language]?.[at.platform] ?? '';
    // A spelling checker would underline every Hinglish word.
    area.spellcheck = at.language === 'english';
    area.setAttribute('aria-label', `Your ${NAME[at.platform]} post in ${LANGUAGE[at.language]}`);
    area.setSelectionRange(0, 0);
    area.scrollTop = 0;
    open.textContent = `Open ${NAME[at.platform]}`;
    measure();
  };
  area.oninput = () => { at.posts[at.language]![at.platform] = area.value; measure(); };
  area.onkeydown = (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) open.click(); };

  const shown = s.commits.slice(0, s.clip ? 1 : 2);
  const more = s.commits.length - shown.length;
  // Heights need the element in the page.
  afterMount = () => { select(); if (!wasDraft) area.focus({ preventScroll: true }); };

  return [
    h('div', { class: 'row head' }, platforms.el, languages.el, h('span', { class: 'gap' }), closeButton()),
    area,
    s.validationError && h('p', { class: 'problem', role: 'alert' }, s.validationError),
    s.grounded && h('details', { class: 'post-evidence' }, h('summary', {}, 'Post evidence'),
      s.grounded.coverage && h('p', {}, 'Recorded memory: ' + s.grounded.coverage),
      h('ul', {}, ...s.grounded.evidence.map((item) => h('li', {}, item.text,
        h('small', {}, [item.status, ...(item.references?.length ? item.references : [item.source])].join(' · ')))))),
    s.grounded && h('div', { class: 'row tools' },
      button('Save edits', 'link', () => { if (!open.disabled) chirp.send({ type: 'post-save', text: area.value }); }),
      button('Regenerate', 'link', () => chirp.send({ type: 'post-variant', platform: s.platform, language: s.language, regenerate: true })),
      button('Make video', 'link', () => chirp.send({ type: 'post-video', text: area.value })),
      button('Change story', 'link', () => chirp.send({ type: 'write-post' }))),
    picturePart(s),
    s.clip && !s.choices && h('div', { class: 'picture' }, player(s.clip), h('div', { class: 'about' }, h('span', {}, 'Watch it, then drag it into the post.'),
      h('div', { class: 'row' }, inFolder(s.clip), button('Leave out', 'link', () => chirp.send({ type: 'clip-remove' }))))),
    !s.choices && h('div', { class: 'meta' },
      s.quotes.length > 0 && h('div', { class: 'from' }, h('span', { class: 'quiet' }, 'You said'),
        h('ul', {}, ...s.quotes.slice(-2).map((q) => h('li', { title: q }, `“${q}”`)), s.quotes.length > 2 && h('li', { class: 'quiet' }, `and ${s.quotes.length - 2} more`))),
      shown.length > 0 && h('div', { class: 'from' }, h('span', { class: 'quiet' }, s.quotes.length ? 'Commits' : 'From'),
        h('ul', {}, ...shown.map((c) => h('li', { title: c.subject }, h('code', {}, c.shortHash), ' ', c.subject)),
          more > 0 && h('li', { class: 'quiet' }, `and ${more} more`))),
      h('details', {}, h('summary', {}, 'What was sent'), h('p', {}, s.sentSummary))),
    h('div', { class: 'row foot' }, count, sample(s.mock), h('span', { class: 'gap' }), open),
  ];
}

// ---- the first minutes --------------------------------------------------

const startDemo = () => chirp.send({ type: 'demo' });

/** One made-up project on four days. */
function demo(s: View<'demo'>): Child[] {
  const next = s.stages.find((stage) => !stage.seen) ?? null;
  const rows = s.stages.map((stage) => {
    const row = h('button', { type: 'button', class: `stage ${stage === next ? 'next' : ''}`, onclick: () => chirp.send({ type: 'demo-stage', id: stage.id }) },
      h('span', { class: 'when' }, `Day ${stage.day}`), h('span', { class: 'what' }, h('b', {}, stage.title), h('span', { class: 'quiet' }, stage.story)));
    if (stage.seen) { const tick = icon('check'); tick.removeAttribute('aria-hidden'); tick.setAttribute('role', 'img'); tick.setAttribute('aria-label', 'Seen'); row.append(tick); }
    return h('li', {}, row);
  });
  const languages = segmented<Language>('Language', [['hinglish', 'Hinglish', true], ['english', 'English', true]], (l) => { if (l !== s.language) chirp.send({ type: 'demo', language: l }); });
  languages.set(s.language);
  afterMount = () => bubble.querySelector<HTMLElement>('.next, .foot .primary')?.focus({ preventScroll: true });
  const close = closeButton();
  close.onclick = () => chirp.send({ type: 'demo-end' });
  return [
    h('div', { class: 'row head' }, h('p', { class: 'title', role: 'status' }, next ? 'One project, four moments.' : "That's Chirp, from first commit to launch."), h('span', { class: 'gap' }), sample(true), close),
    h('p', { class: 'body' }, next ? 'Tidepool is a made-up tide app. Pick a day to see what I say about it. You need no key, Git or folder.' : 'These posts were written by hand for the demo. With your own project and a key, Sarvam writes them from what you did and said.'),
    h('ol', { class: 'stages' }, ...rows),
    h('div', { class: 'row foot' }, languages.el, h('span', { class: 'gap' }), button('Use my own project', next ? 'plain' : 'primary', () => chirp.send({ type: 'demo-end' }))),
  ];
}

/** The project as it is that day, before the penguin wakes up. */
function demoStage({ stage }: View<'demo-stage'>): Child[] {
  const more = stage.total - stage.commits.length;
  afterMount = () => bubble.querySelector<HTMLElement>('button.primary')?.focus({ preventScroll: true });
  return [
    h('div', { class: 'row head' }, h('p', { class: 'title', role: 'status' }, `Day ${stage.day}: ${stage.title.toLowerCase()}`), h('span', { class: 'gap' }), sample(true), closeButton()),
    h('p', { class: 'body' }, stage.story),
    h('div', { class: 'show project' },
      h('span', { class: 'quiet' }, `tidepool, ${stage.total} commits`),
      h('ul', {}, ...stage.commits.map((c) => h('li', { title: c.subject }, h('code', {}, c.shortHash), ' ', c.subject)), more > 0 && h('li', { class: 'quiet' }, `and ${more} more`))),
    h('div', { class: 'row noticed' }, h('span', { class: 'quiet' }, 'Chirp noticed'), h('span', { class: 'evidence' }, stage.noticed)),
    h('div', { class: 'row foot' }, button('Back', 'secondary', startDemo), h('span', { class: 'gap' }), button('Wake Chirp', 'primary', () => chirp.send({ type: 'demo-play' }))),
  ];
}

function welcome(): Child[] {
  afterMount = () => bubble.querySelector<HTMLElement>('button.primary')?.focus();
  return [
    h('div', { class: 'row head' }, h('p', { class: 'title', role: 'status' }, "Hi, I'm Chirp. Would you like a walkthrough?"), h('span', { class: 'gap' })),
    h('p', { class: 'body' }, "Seven stops, about a minute. I'll show you everything I do."),
    h('div', { class: 'offer' }, h('p', {}, h('b', {}, 'Judging Chirp, or short on time?'), ' See it react to a sample project at four stages.'), button('Try the demo project', 'secondary', startDemo)),
    h('div', { class: 'row foot' }, button('Show me around', 'primary', () => chirp.send({ type: 'tour-start' })), h('span', { class: 'gap' }), button('Skip', 'plain', () => chirp.send({ type: 'tour-end' }))),
  ];
}

let stop = 0;
function goTo(n: number) {
  stop = Math.min(STOPS(nest.look, isMac).length - 1, Math.max(0, n));
  render({ view: 'tour' });
}

function tour(): Child[] {
  const stops = STOPS(nest.look, isMac);
  const at = stops[stop]!;
  const last = stop === stops.length - 1;
  const end = () => chirp.send({ type: 'tour-end' });
  afterMount = () => bubble.querySelector<HTMLElement>('button.primary')?.focus({ preventScroll: true });
  return [
    h('div', { class: 'row head' }, h('p', { class: 'title', role: 'status' }, at.title), h('span', { class: 'gap' }), !last && button('Skip', 'link', end)),
    at.show(),
    at.body && h('p', { class: 'body' }, at.body),
    h('div', { class: 'row foot' }, h('span', { class: 'stops', role: 'img', 'aria-label': `Stop ${stop + 1} of ${stops.length}` }, ...stops.map((_, i) => h('i', { class: i === stop ? 'on' : '' }))), h('span', { class: 'gap' }),
      stop > 0 && button('Back', 'secondary', () => goTo(stop - 1)),
      last ? button(nest.name === null ? 'Give me a folder' : 'Done', 'primary', end) : button('Next', 'primary', () => goTo(stop + 1))),
  ];
}

const FOLDER = `<svg viewBox="0 0 64 52" width="64" height="52" aria-hidden="true">
  <path fill="#b93a18" d="M2 46V8q0-5 5-5h17q3 0 5 2l4 5h24q5 0 5 5v31z"/>
  <path fill="#e4683d" d="M0 21q0-5 5-5h54q5 0 5 5v24q0 5-5 5H5q-5 0-5-5z"/>
</svg>`;

/** Asks for a folder. The whole window takes it, and the empty spot in front of the penguin shows where it goes. */
function dropScene(s: View<'setup'>): Child[] {
  const icon = h('div', { class: 'carry' });
  icon.innerHTML = FOLDER;
  return [
    h('div', { class: 'row head' }, h('p', { class: 'title', role: 'status' }, s.change ? 'Where shall I live now?' : 'Drop your project folder on me.'), h('span', { class: 'gap' }), closeButton()),
    h('div', { class: 'drop' }, icon, h('p', {}, h('b', { class: 'before' }, isMac ? 'Drag a folder here from Finder' : 'Drag a folder here from File Explorer'), h('b', { class: 'over' }, 'Let go, I have it!'))),
    s.error && h('p', { class: 'problem', role: 'alert' }, s.error),
    h('div', { class: 'row foot' }, button('Browse instead', 'secondary', () => chirp.send({ type: 'pick-folder' })),
      s.pretend && button('Use a sample', 'secondary', () => chirp.send({ type: 'sample-folder' })),
      h('span', { class: 'gap' }), !s.change && button('Try the demo project', 'link', startDemo)),
    h('p', { class: 'hint note' }, s.pretend
      ? isMac ? "This is a preview. I put my icon on the folder until you quit, and never read your files." : "This is a preview. I only borrow the folder's name and never open it."
      : 'It needs your Git repository in it. I only look inside this folder.' + (isMac ? ' It wears my icon in Finder while I watch it.' : '')),
  ];
}

function keyScene(s: View<'setup'>): Child[] {
  const typed = bubble.querySelector<HTMLInputElement>('#key')?.value ?? '';
  const input = h('input', { id: 'key', type: 'password', autocomplete: 'off', spellcheck: false, placeholder: 'Paste your Sarvam key', 'aria-label': 'Sarvam key', value: typed });
  const save = () => { if (input.value.trim()) chirp.send({ type: 'save-key', key: input.value }); else input.focus(); };
  input.onkeydown = (e) => { if (e.key === 'Enter') save(); };
  afterMount = () => input.focus();
  return [
    h('div', { class: 'row head' }, h('p', { class: 'title', role: 'status' }, `Cosy! Now I need a voice.`), h('span', { class: 'gap' }), closeButton()),
    h('p', { class: 'body' }, 'Sarvam lets me listen, talk and write. The key stays on this computer.'),
    h('div', { class: 'field' }, h('div', { class: 'row' }, input, button('Save', 'primary', save))),
    s.error && h('p', { class: 'problem', role: 'alert' }, s.error),
    h('div', { class: 'row foot' }, button('Get a key', 'link', () => chirp.send({ type: 'get-key' })), h('span', { class: 'gap' }), button('Try without one', 'secondary', () => chirp.send({ type: 'sample-mode' }))),
  ];
}

function setup(s: View<'setup'>): Child[] {
  if (!s.folder || s.change) return dropScene(s);
  if (!s.hasKey || s.error) return keyScene(s);
  const offer = !!s.offerReplay && h('div', { class: 'offer' }, h('p', {}, `Want clips too? I can keep the last ${nest.look.clipSeconds} seconds of your screen, so you can save a moment after it happened.`),
    button('Turn on instant replay', 'secondary', () => chirp.send({ type: 'replay-on' })));
  afterMount = () => bubble.querySelector<HTMLElement>('button.primary')?.focus();
  return [
    h('div', { class: 'row head' }, h('p', { class: 'title', role: 'status' }, `Cosy! I live in ${nest.name} now.`), h('span', { class: 'gap' }), closeButton()),
    h('p', { class: 'body' }, s.sample ? "I'll nap in here. Make a commit and I'll wake up. Without a key, what I write is sample text." : "I'll nap in here and wake up when you ship something."),
    offer,
    !s.pretend && h('div', { class: 'row foot' }, h('span', { class: 'hint' }, `${hotkey()} calls me any time.`), h('span', { class: 'gap' }), button('Settings', 'link', () => chirp.send({ type: 'open-settings' })),
      button('Done', 'primary', () => chirp.send({ type: 'close' }))),
  ];
}

function opened(s: View<'opened'>): Child[] {
  const other: Platform = s.platform === 'x' ? 'linkedin' : 'x';
  const name = NAME[s.platform];
  const title = s.clipboard === 'picture'
    ? `Press ${PASTE} in ${name} to add your screenshot.`
    : s.pasteNeeded ? `${name} is open. Press ${PASTE} to paste your post.` : `${name} is open with your post in it.`;
  const body = s.clipboard === 'picture'
    ? s.platform === 'x' ? 'X is open with your post in it. The screenshot is on your clipboard.' : 'The screenshot is on your clipboard now.'
    : [
      s.pasteNeeded ? 'It was too long to fill in for you, so I put it on your clipboard.' : `If the box is empty, press ${PASTE}. The text is on your clipboard.`,
      s.hasPicture ? 'Once the text is in, copy the screenshot.' : '',
    ].join(' ').trim();
  return [
    h('div', { class: 'row head' }, h('p', { class: 'title', role: 'status' }, title), h('span', { class: 'gap' }), closeButton()),
    h('p', { class: 'body' }, body),
    s.clip && h('div', { class: 'picture' }, player(s.clip), h('div', { class: 'about' }, h('span', {}, `Drag this into ${name}.`), h('div', { class: 'row' }, inFolder(s.clip)))),
    h('div', { class: 'row foot' },
      s.hasPicture && (s.clipboard === 'text'
        ? button('Copy screenshot', 'primary', () => chirp.send({ type: 'copy', what: 'picture' }))
        : button('Copy text', 'secondary', () => chirp.send({ type: 'copy', what: 'text' }))),
      button(`Post on ${NAME[other]} too`, 'secondary', () => chirp.send({ type: 'choose', platform: other }))),
  ];
}

function error(s: View<'error'>): Child[] {
  return [
    h('p', { class: 'title', role: 'alert' }, s.message),
    h('div', { class: 'row foot' },
      s.canRetry && button('Try again', 'primary', () => chirp.send({ type: 'retry' })),
      h('span', { class: 'gap' }), button('Close', 'plain', () => chirp.send({ type: 'close' }))),
  ];
}

// ---- drawing -----------------------------------------------------------

const MOOD: Record<UiState['view'], Mood> = {
  hidden: 'away', // or asleep, see below
  welcome: 'idle', tour: 'idle', demo: 'idle', 'demo-stage': 'asleep',
  setup: 'idle', nudge: 'idle', ask: 'idle', saved: 'happy', diary: 'idle', 'post-scope': 'idle', drafting: 'thinking', draft: 'idle', opened: 'happy', error: 'sorry',
  replay: 'idle', filming: 'thinking', short: 'happy',
};
let afterMount: (() => void) | null = null;
let current: UiState['view'] = 'hidden';

function contents(s: Exclude<UiState, { view: 'hidden' }>, before: UiState['view']): Child[] {
  switch (s.view) {
    case 'welcome': return welcome();
    case 'tour': return tour();
    case 'demo': return demo(s);
    case 'demo-stage': return demoStage(s);
    case 'setup': return setup(s);
    case 'nudge': return nudge(s);
    case 'ask': return ask(s);
    case 'saved': return saved(s);
    case 'diary': return diary(s);
    case 'replay': return replay(s);
    case 'filming': return filming(s);
    case 'short': return short(s);
    case 'post-scope': return postScope(s);
    case 'drafting': return drafting(s);
    case 'draft': return draft(s, before === 'draft');
    case 'opened': return opened(s);
    case 'error': return error(s);
  }
}

/** The only way it speaks: never while muted, and never into the user's own recording. */
function speak(line: string, speech: Speech | null, standIn?: StandInVoice) {
  if (reply?.recorder || reply?.starting) return;
  if (nest.look.voice && speech) void bird.say(speech, line.length);
  else if (nest.look.voice && standIn) bird.standIn(standIn.text, standIn.lang, line);
  else void bird.say(null, line.length);
}

let toldStop = -1;

function render(s: UiState) {
  // The same nudge comes again when a setting changes. It has been said already.
  if (s.view === 'nudge' && shown.view === 'nudge' && s.line === shown.line) { shape.draw(); return hitTest(); }
  const before = current;
  const newFolder = s.view === 'setup' && !!s.folder && waiting;
  current = s.view;
  shown = s;
  if (s.view !== 'tour') stop = 0;
  if (s.view === 'nudge') bird.temper(s.level);
  else if (s.view !== 'hidden') bird.temper(0); // Any other answer than "Not now" cheers it up.
  const at = s.view === 'tour' ? STOPS(nest.look, isMac)[stop]! : null;
  if (at) bird.temper(at.temper ?? 0);
  bird.mood(at ? at.mood : newFolder ? 'happy' : s.view === 'hidden' && nest.nap && nest.name !== null ? (nest.pose ? 'idle' : 'asleep') : MOOD[s.view]);
  waiting = s.view === 'setup' && (!s.folder || !!s.change);
  perch.classList.toggle('small', (s.view === 'hidden' && !nest.pose) || s.view === 'demo-stage' || at?.mood === 'asleep');
  perch.dataset.nest = waiting ? 'ghost' : at ? 'here' : nest.name === null ? 'none' : s.view === 'hidden' && !nest.nap ? 'away' : 'here';
  document.getElementById('nest-name')!.textContent = waiting ? 'folder goes here' : nest.name ?? (at ? 'my-project' : '');
  dot.hidden = at ? !at.filming : nest.replay === 'off';
  if (at) dot.dataset.replay = 'on'; else dot.dataset.replay = nest.replay;
  if (s.view !== 'ask') { stopListening(); reply = null; lastAsk = null; }
  if (s.view !== 'tour') toldStop = -1;
  const sameStop = s.view === 'tour' && toldStop === stop;
  if (s.view !== 'nudge' && !sameStop && !(s.view === 'saved' && before === 'saved') && !(s.view === 'ask' && s.phase === 'question' && reply?.id === s.id)) bird.hush();

  if (s.view === 'hidden') {
    // The bubble keeps its content while it shrinks away.
    bubble.classList.add('leaving');
    bubble.inert = true;
    hitTest();
    frost();
    return;
  }
  // For a question the user asked for, the voice follows when it is ready.
  const newQuestion = s.view === 'ask' && s.id !== reply?.id && (!s.logged || !!s.standIn);
  afterMount = null;
  const kids = contents(s, before).filter((k): k is Node | string => !!k);
  const where = nest.demo && s.view !== 'demo' && s.view !== 'demo-stage' &&
    h('div', { class: 'row where' }, h('span', { class: 'quiet' }, nest.demo), h('span', { class: 'gap' }), button('All stages', 'link', startDemo));
  const page = h('div', { class: 'page' }, ...(where ? [where] : []), ...kids);
  bubble.replaceChildren(shape.el, page);
  shape.draw();
  bubble.dataset.view = s.view;
  bubble.classList.remove('leaving');
  bubble.inert = false;
  bubble.hidden = false;
  if (before === 'hidden') restart(bubble, 'arriving');
  else if (before === s.view && s.view !== 'nudge') bubble.classList.remove('arriving', 'changing');
  else restart(bubble, 'changing');
  (afterMount as (() => void) | null)?.();
  if (s.view === 'ask') bird.mood(reply?.recorder ? 'listening' : s.phase === 'hearing' ? 'thinking' : 'idle');
  if (at && !sameStop) {
    toldStop = stop;
    if (at.talks) speak(at.talks.text, null, standInFor(at.talks.spoken, 'hinglish'));
  }
  if (s.view === 'nudge' || newQuestion) speak(s.line, s.speech, s.standIn);
  hitTest();
  frost();
}

let frostUntil = 0;
let frostFrame = 0;

/** Tells the frosted window where the bubble is, for as long as it may be moving. */
function frost() {
  if (!nest.glass) return;
  frostUntil = performance.now() + 900;
  cancelAnimationFrame(frostFrame);
  let last = '';
  const tick = () => {
    const { x, y, width, height } = bubble.getBoundingClientRect();
    // An opaque bubble needs no glass, and would show its edge.
    const at = bubble.hidden || nest.look.contrast ? null : { x, y, width, height, opacity: Number(getComputedStyle(bubble).opacity) };
    const key = JSON.stringify(at);
    if (key !== last) chirp.frost(at);
    last = key;
    if (performance.now() < frostUntil) frostFrame = requestAnimationFrame(tick);
  };
  tick();
}
new ResizeObserver(frost).observe(bubble);

function restart(el: HTMLElement, cls: string) {
  el.classList.remove('arriving', 'changing');
  void el.offsetWidth;
  el.classList.add(cls);
}

// ---- click-through -----------------------------------------------------

let pointer: { x: number; y: number } | null = null;
let interactive = false;
/** No folder yet: the whole window listens, because a drag never reaches a window that lets clicks through. */
let waiting = false;
let shown: UiState = { view: 'hidden' };

function hitTest(buttons = 0) {
  // Mid-drag (selecting text) the pointer may leave the bubble; keep the window solid until release.
  if (buttons && interactive) return;
  const el = pointer && document.elementFromPoint(pointer.x, pointer.y);
  const on = waiting || !!el?.closest(current === 'hidden' ? '#bird svg, .nest-front' : '#bubble, #bird svg, .nest-front');
  if (on !== interactive) chirp.setInteractive((interactive = on));
}
// The mouse is silent during a drag, so a move means that it ended somewhere else.
addEventListener('mousemove', () => carrying(false));
addEventListener('mousemove', (e) => { pointer = { x: e.clientX, y: e.clientY }; hitTest(e.buttons); });
addEventListener('mouseup', (e) => { pointer = { x: e.clientX, y: e.clientY }; hitTest(); });
document.documentElement.addEventListener('mouseleave', (e) => { if (!e.buttons) { pointer = null; hitTest(); } });

addEventListener('keydown', (e) => {
  // Half an answer is not thrown away by a stray key.
  if (current === 'tour' && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) return goTo(stop + (e.key === 'ArrowRight' ? 1 : -1));
  if (e.key === 'Escape' && current === 'demo') return chirp.send({ type: 'demo-end' });
  if (e.key === 'Escape' && (current === 'tour' || current === 'welcome')) return chirp.send({ type: 'tour-end' });
  if (e.key === 'Escape' && current !== 'hidden' && !(current === 'ask' && (reply?.text.trim() || reply?.recorder))) chirp.send({ type: 'close' });
});

// ---- moving it along the edge, waking it, giving it a folder ------------

let grab: { x: number; moved: boolean } | null = null;
perch.addEventListener('mousedown', (e) => { if (e.button === 0) grab = { x: e.screenX, moved: false }; });
addEventListener('mousemove', (e) => {
  if (!grab || !e.buttons) return;
  const dx = e.screenX - grab.x;
  if (Math.abs(dx) > 4) grab.moved = true;
  if (grab.moved) chirp.drag(dx);
});
addEventListener('mouseup', () => {
  if (grab?.moved) chirp.drag(null);
  else if (grab && current === 'hidden') chirp.send({ type: 'wake' });
  grab = null;
});

/** Something from outside is over the window. Until there is a folder all of it counts; later only the penguin does. */
let over = false;
function carrying(on: boolean) {
  if (on === over) return;
  over = on;
  perch.classList.toggle('catch', on);
  bubble.classList.toggle('catch', on && waiting);
  // Half asleep it couldn't catch anything.
  if (current === 'hidden') { bird.mood(on ? 'idle' : 'asleep'); perch.classList.toggle('small', !on); }
}
const welcomes = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files') && (waiting || !!(e.target as Element | null)?.closest?.('#perch'));
addEventListener('dragover', (e) => {
  e.preventDefault();
  const yes = welcomes(e);
  if (e.dataTransfer) e.dataTransfer.dropEffect = yes ? 'copy' : 'none';
  carrying(yes);
});
addEventListener('dragleave', (e) => { if (!e.relatedTarget) carrying(false); });
addEventListener('drop', (e) => {
  e.preventDefault();
  carrying(false);
  const file = e.dataTransfer?.files[0];
  if (file && welcomes(e)) chirp.dropFolder(file);
});

// A click on the dot is not a click on the penguin.
dot.addEventListener('mousedown', (e) => e.stopPropagation());
dot.onclick = () => chirp.send({ type: 'replay-pause' });

mute.addEventListener('mousedown', (e) => e.stopPropagation());
mute.onclick = () => chirp.send({ type: 'mute' });
const SPEAKER = '<svg viewBox="0 0 20 20" width="19" height="19" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7.800h2.800L10 4.300v11.400L5.800 12.200H3Z" fill="currentColor"/>';
const MUTE_ICON = { on: `${SPEAKER}<path d="M12.800 7.600a3.400 3.400 0 0 1 0 4.800M15 5.400a6.500 6.500 0 0 1 0 9.200"/></svg>`, off: `${SPEAKER}<path d="M13 8l4 4M17 8l-4 4"/></svg>` };
function showMute(voice: boolean) {
  if (mute.dataset.voice === String(voice)) return;
  mute.dataset.voice = String(voice);
  mute.innerHTML = voice ? MUTE_ICON.on : MUTE_ICON.off;
  mute.title = voice ? 'Mute the penguin' : 'Unmute the penguin';
  mute.setAttribute('aria-label', mute.title);
  if (!voice) bird.hush();
}

/** The settings that are only a matter of looks and sound. */
function follow(look: NestView['look']) {
  const root = document.documentElement;
  root.style.setProperty('--size', String(look.size));
  root.style.setProperty('--nap', String(look.napSize));
  root.style.setProperty('--text', String(look.text));
  root.toggleAttribute('data-calm', look.calm);
  root.toggleAttribute('data-contrast', look.contrast);
  bird.calm = look.calm;
  bird.volume = look.volume;
  showMute(look.voice);
  shape.reach(79 * (look.size / look.text));
}

/** What the folder and the sleeping penguin show, without touching the bubble. */
function showNest() {
  if (current === 'hidden') return render(shown);
  if (current === 'tour') return;
  if (!waiting) document.getElementById('nest-name')!.textContent = nest.name ?? '';
  dot.hidden = nest.replay === 'off';
  dot.dataset.replay = nest.replay;
}

chirp.onNest((n) => {
  const before = nest;
  nest = n;
  document.documentElement.toggleAttribute('data-glass', n.glass && !n.look.contrast);
  follow(n.look);
  frost();
  dot.title = n.replay === 'paused' ? 'Replay paused. Click to start.' : `Keeping the last ${n.look.clipSeconds} seconds. Click to pause.`;
  dot.setAttribute('aria-label', dot.title);
  document.documentElement.style.setProperty('--sink', `${n.sink / n.look.size}px`);
  if (current === 'hidden' || before.replay !== n.replay || before.name !== n.name) showNest();
});
chirp.onSay((u) => {
  // Typing means the question has been read.
  if (nest.look.voice && !reply?.typing && (current === 'ask' || current === 'saved')) speak(u.line, u.speech, u.standIn);
});
chirp.onState(render);
chirp.ready();
