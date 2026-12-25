import { clipUrl, type NestView, type UiState } from '../shared/ipc';
import type { Clip, DiaryEntry, Language, Platform, PostText } from '../shared/types';
import { X_LIMIT } from '../shared/types';
import { xLength } from '../core/xlength';
import { Bird, type Mood } from './bird';
import { Shape } from './shape';
import { MAX_SECONDS, Recorder } from './recorder';

const NAME: Record<Platform, string> = { x: 'X', linkedin: 'LinkedIn' };
const LIMIT: Record<Platform, number> = { x: X_LIMIT, linkedin: 3000 };
const LANGUAGE: Record<Language, string> = { hinglish: 'Hinglish', english: 'English' };
const isMac = navigator.userAgent.includes('Macintosh');
const PASTE = isMac ? 'Cmd+V' : 'Ctrl+V';
const HOTKEY = isMac ? 'Cmd+Shift+Y' : 'Ctrl+Shift+Y';
const CLIP_KEYS = isMac ? 'Cmd+Option+R' : 'Ctrl+Alt+R';

const bubble = document.getElementById('bubble')!;
const bird = new Bird(document.getElementById('bird')!);
const shape = new Shape(bubble);
const perch = document.getElementById('perch')!;
const chirp = window.chirp;
let nest: NestView = { name: null, nap: false, sink: 0, replay: 'off' };

type Child = Node | string | false | null | undefined;
type Props = Record<string, unknown> & { class?: string; onclick?: (e: MouseEvent) => void };

/** Text only ever enters as text nodes, so commit messages cannot inject markup. */
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = String(v);
    else if (k.includes('-') || k === 'role') el.setAttribute(k, String(v));
    else (el as unknown as Record<string, unknown>)[k] = v;
  }
  for (const kid of kids) if (kid) el.append(kid);
  return el;
}

const button = (label: string, cls: string, onclick: () => void, props: Props = {}) =>
  h('button', { type: 'button', class: cls, onclick, ...props }, label);

const sample = (mock: boolean) =>
  mock && h('span', { class: 'sample', title: 'Running without Sarvam. Everything here is sample text.' }, 'sample');

const closeButton = () => {
  const b = button('', 'close', () => chirp.send({ type: 'close' }), { 'aria-label': 'Close' });
  b.innerHTML = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.700" stroke-linecap="round"/></svg>';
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

const MIC = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><rect x="5.600" y="1.500" width="4.800" height="8" rx="2.400" fill="currentColor"/><path d="M3.200 7.500a4.800 4.800 0 0 0 9.600 0M8 12.300v2.200" fill="none" stroke="currentColor" stroke-width="1.500" stroke-linecap="round"/></svg>';
const micButton = (label: string, cls: string, onclick: () => void) => {
  const b = button('', `${cls} mic`, onclick);
  b.innerHTML = MIC;
  b.append(label);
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
      h('div', { class: 'row foot' }, h('span', { class: 'hint' }, 'Hindi, English or both'), h('span', { class: 'gap' }),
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
      s.pretend && s.heard && h('p', { class: 'hint note' }, "The preview can't turn speech into text, so this answer is made up. Change it to your own words and see them in the post."),
      h('div', { class: 'row foot' }, micButton(mine.text ? 'Say more' : 'Speak', 'secondary', () => void listen()),
        s.canRetry && button('Try again', 'secondary', () => chirp.send({ type: 'hear-again' })), h('span', { class: 'gap' }), save)];
  }
  if (s.logged) afterMount = () => bubble.querySelector<HTMLElement>('button.primary')?.focus();
  return [...top,
    h('div', { class: 'row' }, micButton('Speak', 'primary', () => void listen()),
      button('Type', 'secondary tall', () => { mine.typing = true; chirp.send({ type: 'typing' }); again(); }),
      h('span', { class: 'gap' }), button('Not now', 'plain', () => chirp.send({ type: 'not-now' }))),
    s.logged && s.waiting > 0 && h('div', { class: 'row links' },
      button('Write a post', 'link', () => chirp.send({ type: 'write-post' })), button('Open diary', 'link', () => chirp.send({ type: 'open-diary' }))),
  ];
}

function saved(s: View<'saved'>): Child[] {
  return [
    h('div', { class: 'row head' }, h('p', { class: 'title', role: 'status' }, s.line), h('span', { class: 'gap' }), closeButton()),
    h('div', { class: 'row foot' }, button('Write a post', 'primary', () => chirp.send({ type: 'write-post' })),
      button('Open diary', 'secondary tall', () => chirp.send({ type: 'open-diary' })), h('span', { class: 'gap' }), button('Later', 'plain', () => chirp.send({ type: 'close' }))),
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
      s.clips > 0 && button('Make a short', 'secondary tall', () => chirp.send({ type: 'make-short' })),
      s.waiting > 0 && button('Write a post', 'primary', () => chirp.send({ type: 'write-post' }))),
  ];
}

function replay(s: View<'replay'>): Child[] {
  const top = (text: string) => h('div', { class: 'row head' }, h('p', { class: 'title', role: 'status' }, text), h('span', { class: 'gap' }), closeButton());
  if (s.state === 'on') {
    return [top("I've got the last 30 seconds."), h('p', { class: 'body' }, `Press ${CLIP_KEYS} when something breaks or finally works, and I'll save them. Click the red dot on my folder to pause.`)];
  }
  if (s.state === 'blocked') {
    return [top('macOS wants your OK first.'), h('p', { class: 'body' }, 'Turn on Chirp under Screen & System Audio Recording, then quit and reopen me. I never record sound.'),
      h('div', { class: 'row foot' }, button('Open settings', 'primary', () => chirp.send({ type: 'open-privacy' })))];
  }
  return [top('Shall I keep the last 30 seconds of your screen?'),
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
  const platforms = segmented<Platform>('Where to post', [['x', 'X', true], ['linkedin', 'LinkedIn', true]], (p) => go(() => { at.platform = p; }));
  const languages = segmented<Language>('Language', [['hinglish', 'Hinglish', written('hinglish')], ['english', 'English', written('english')]], (l) => go(() => { at.language = l; }));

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

function setup(s: View<'setup'>): Child[] {
  const title = (text: string) => h('div', { class: 'row head' }, h('p', { class: 'title', role: 'status' }, text), h('span', { class: 'gap' }), closeButton());
  const offer = !!s.offerReplay && h('div', { class: 'offer' }, h('p', {}, 'Want clips too? I can keep the last 30 seconds of your screen, so you can save a moment after it happened.'),
    button('Turn on instant replay', 'secondary', () => chirp.send({ type: 'replay-on' })));
  if (s.pretend) {
    return s.folder
      ? [title(`Cosy! I live in ${nest.name} now.`), h('p', { class: 'body' }, "I'll nap in here and wake up when you ship something."), offer]
      : [
        title("Hi, I'm Chirp. Give me a folder to live in."),
        h('p', { class: 'body' }, 'Drop your project folder on me, or pick one.'),
        h('div', { class: 'row foot' }, button('Choose folder', 'primary', () => chirp.send({ type: 'pick-folder' })),
          button('Use a sample', 'secondary', () => chirp.send({ type: 'sample-folder' }))),
        h('p', { class: 'hint note' }, isMac ? "This is a preview. I put my icon on the folder until you quit, and never read your files." : "This is a preview. I only borrow the folder's name and never open it."),
      ];
  }
  const done = s.hasKey && !!s.folder && !s.error;
  const typed = bubble.querySelector<HTMLInputElement>('#key')?.value ?? '';

  const input = h('input', { id: 'key', type: 'password', autocomplete: 'off', spellcheck: false, placeholder: 'Paste your key', value: typed });
  const save = () => { if (input.value.trim()) chirp.send({ type: 'save-key', key: input.value }); else input.focus(); };
  input.onkeydown = (e) => { if (e.key === 'Enter') save(); };
  const field = h('div', { class: 'row' }, input, button('Save key', s.folder ? 'primary' : 'secondary', save));
  field.hidden = s.hasKey;
  const saved = s.hasKey && h('div', { class: 'row value' }, h('span', { class: 'path' }, 'Saved'), h('span', { class: 'gap' }),
    button('Replace', 'secondary', () => { field.hidden = false; (saved as HTMLElement).hidden = true; input.focus(); }));
  const pick = () => chirp.send({ type: 'pick-folder' });

  afterMount = () => (s.folder && !s.hasKey ? input : bubble.querySelector<HTMLElement>('button.primary'))?.focus();

  return [
    h('div', { class: 'row head' },
      h('p', { class: 'title' }, done ? `Cosy! I'll nap in ${nest.name} and wake up when you ship something.` : s.hasKey && s.folder ? 'One thing to fix first.' : "Hi, I'm Chirp. Give me your project folder and I'll tell you when it's worth a post."),
      h('span', { class: 'gap' }), closeButton()),
    h('div', { class: 'field' },
      h('span', { class: 'label' }, 'Project folder'),
      s.folder
        ? h('div', { class: 'row value' }, h('span', { class: 'path', title: s.folder }, h('bdi', {}, s.folder)), h('span', { class: 'gap' }), button('Change', 'secondary', pick))
        : button('Choose folder', 'primary wide', pick),
      !s.folder && h('span', { class: 'hint' }, 'Or drop it on me. It needs your Git repository in it, and I only look inside this folder.' + (isMac ? ' It wears my icon in Finder while I watch it.' : ''))),
    h('div', { class: 'field' },
      h('label', { class: 'label', htmlFor: 'key' }, 'Sarvam key'),
      saved, field,
      !s.hasKey && h('span', { class: 'hint' }, 'Get one at dashboard.sarvam.ai. It stays on this computer.')),
    s.error && h('p', { class: 'problem', role: 'alert' }, s.error),
    done && offer,
    done && h('div', { class: 'row foot' }, h('span', { class: 'hint' }, `${HOTKEY} calls me any time.`), h('span', { class: 'gap' }),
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
  setup: 'idle', nudge: 'idle', ask: 'idle', saved: 'happy', diary: 'idle', drafting: 'thinking', draft: 'idle', opened: 'happy', error: 'sorry',
  replay: 'idle', filming: 'thinking', short: 'happy',
};
let afterMount: (() => void) | null = null;
let current: UiState['view'] = 'hidden';

function contents(s: Exclude<UiState, { view: 'hidden' }>, before: UiState['view']): Child[] {
  switch (s.view) {
    case 'setup': return setup(s);
    case 'nudge': return nudge(s);
    case 'ask': return ask(s);
    case 'saved': return saved(s);
    case 'diary': return diary(s);
    case 'replay': return replay(s);
    case 'filming': return filming(s);
    case 'short': return short(s);
    case 'drafting': return drafting(s);
    case 'draft': return draft(s, before === 'draft');
    case 'opened': return opened(s);
    case 'error': return error(s);
  }
}

function render(s: UiState) {
  const before = current;
  current = s.view;
  if (s.view === 'nudge') bird.temper(s.level);
  else if (s.view !== 'hidden') bird.temper(0); // Any other answer than "Not now" cheers it up.
  bird.mood(s.view === 'hidden' && nest.nap && nest.name !== null ? 'asleep' : MOOD[s.view]);
  perch.classList.toggle('small', s.view === 'hidden');
  perch.dataset.nest = nest.name === null ? 'none' : s.view === 'hidden' && !nest.nap ? 'away' : 'here';
  waiting = s.view === 'setup' && !s.folder;
  if (s.view === 'nudge') bubble.dataset.level = String(s.level);
  else if (s.view !== 'hidden') delete bubble.dataset.level;
  if (s.view !== 'ask') { stopListening(); reply = null; lastAsk = null; }
  if (s.view !== 'nudge' && !(s.view === 'ask' && s.phase === 'question' && reply?.id === s.id)) bird.hush();

  if (s.view === 'hidden') {
    // The bubble keeps its content while it shrinks away.
    bubble.classList.add('leaving');
    bubble.inert = true;
    hitTest();
    return;
  }
  const newQuestion = s.view === 'ask' && s.id !== reply?.id && !s.logged;
  afterMount = null;
  const kids = contents(s, before).filter((k): k is Node | string => !!k);
  bubble.replaceChildren(shape.el, ...kids);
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
  if (s.view === 'nudge' || newQuestion) {
    if (s.standIn) bird.standIn(s.standIn.text, s.standIn.lang, s.line.length);
    else void bird.say(s.speech, s.line.length);
  }
  hitTest();
}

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

function hitTest(buttons = 0) {
  // Mid-drag (selecting text) the pointer may leave the bubble; keep the window solid until release.
  if (buttons && interactive) return;
  const el = pointer && document.elementFromPoint(pointer.x, pointer.y);
  const on = waiting || !!el?.closest(current === 'hidden' ? '#bird svg, .nest-front' : '#bubble, #bird svg, .nest-front');
  if (on !== interactive) chirp.setInteractive((interactive = on));
}
addEventListener('mousemove', (e) => { pointer = { x: e.clientX, y: e.clientY }; hitTest(e.buttons); });
addEventListener('mouseup', (e) => { pointer = { x: e.clientX, y: e.clientY }; hitTest(); });
document.documentElement.addEventListener('mouseleave', (e) => { if (!e.buttons) { pointer = null; hitTest(); } });

addEventListener('keydown', (e) => {
  // Half an answer is not thrown away by a stray key.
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

const carrying = (on: boolean) => perch.classList.toggle('catch', on && waiting);
addEventListener('dragover', (e) => {
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = waiting ? 'link' : 'none';
  carrying(true);
});
addEventListener('dragleave', (e) => { if (!e.relatedTarget) carrying(false); });
addEventListener('drop', (e) => {
  e.preventDefault();
  carrying(false);
  const file = e.dataTransfer?.files[0];
  if (waiting && file) chirp.dropFolder(file);
});

const dot = document.getElementById('dot') as HTMLButtonElement;
// A click on the dot is not a click on the penguin.
dot.addEventListener('mousedown', (e) => e.stopPropagation());
dot.onclick = () => chirp.send({ type: 'replay-pause' });

chirp.onNest((n) => {
  nest = n;
  dot.hidden = n.replay === 'off';
  dot.dataset.replay = n.replay;
  dot.title = n.replay === 'paused' ? 'Replay paused. Click to start.' : 'Keeping the last 30 seconds. Click to pause.';
  dot.setAttribute('aria-label', dot.title);
  document.documentElement.style.setProperty('--sink', `${n.sink}px`);
  document.getElementById('nest-name')!.textContent = n.name;
});
chirp.onState(render);
chirp.ready();
