import type { UiState } from '../shared/ipc';
import type { Platform } from '../shared/types';
import { X_LIMIT } from '../shared/types';
import { xLength } from '../core/xlength';
import { Bird, type Mood } from './bird';

const NAME: Record<Platform, string> = { x: 'X', linkedin: 'LinkedIn' };
const LIMIT: Record<Platform, number> = { x: X_LIMIT, linkedin: 3000 };
const isMac = navigator.userAgent.includes('Macintosh');
const PASTE = isMac ? 'Cmd+V' : 'Ctrl+V';
const HOTKEY = isMac ? 'Cmd+Shift+Y' : 'Ctrl+Shift+Y';

const bubble = document.getElementById('bubble')!;
const bird = new Bird(document.getElementById('bird')!);
const chirp = window.chirp;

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

function drafting(s: View<'drafting'>): Child[] {
  return [
    h('div', { class: 'row head' }, h('p', { class: 'title', role: 'status' }, `Writing it up for ${NAME[s.platform]}`), h('span', { class: 'gap' }), sample(s.mock), closeButton()),
    h('div', { class: 'scribble', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')),
  ];
}

/** Edits survive tab switches and coming back from the "opened" view. */
let edits: { source: string; text: Record<Platform, string> } | null = null;

function draft(s: View<'draft'>): Child[] {
  const source = JSON.stringify(s.drafts);
  if (edits?.source !== source) edits = { source, text: { x: s.drafts.x, linkedin: s.drafts.linkedin } };
  const text = edits.text;
  let platform = s.platform;

  const area = h('textarea', { id: 'post', spellcheck: true, 'aria-describedby': 'count' });
  const count = h('span', { id: 'count', class: 'count' });
  const open = button('', 'primary', () => {
    if (!open.disabled) chirp.send({ type: 'open', platform, text: area.value });
  });
  const tabs = (['x', 'linkedin'] as const).map((p) =>
    button(NAME[p], 'tab', () => { select(p); area.focus(); }, { role: 'tab', 'aria-controls': 'post' }));

  const measure = () => {
    const n = platform === 'x' ? xLength(area.value) : area.value.length;
    const over = n - LIMIT[platform];
    count.textContent = over > 0 ? `${over} over the limit` : `${n.toLocaleString('en')} / ${LIMIT[platform].toLocaleString('en')}`;
    count.classList.toggle('over', over > 0);
    open.disabled = over > 0 || !area.value.trim();
    area.style.height = 'auto';
    area.style.height = `${area.scrollHeight + 4}px`;
  };
  const select = (p: Platform) => {
    platform = p;
    tabs.forEach((t, i) => {
      const on = (i === 0) === (p === 'x');
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
    });
    area.value = text[p];
    area.setAttribute('aria-label', `Your ${NAME[p]} post`);
    area.setSelectionRange(0, 0);
    area.scrollTop = 0;
    open.textContent = `Open ${NAME[p]}`;
    measure();
  };
  area.oninput = () => { text[platform] = area.value; measure(); };
  area.onkeydown = (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) open.click(); };

  const shown = s.commits.slice(0, 3);
  const more = s.commits.length - shown.length;
  const tablist = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Where to post' }, ...tabs);
  tablist.onkeydown = (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const next = platform === 'x' ? 'linkedin' : 'x';
    select(next);
    tabs[next === 'x' ? 0 : 1]!.focus();
  };
  // Heights need the element in the page.
  afterMount = () => { select(platform); area.focus({ preventScroll: true }); };

  return [
    h('div', { class: 'row head' }, tablist, h('span', { class: 'gap' }), sample(s.mock), closeButton()),
    area,
    h('div', { class: 'meta' },
      shown.length > 0 && h('div', { class: 'from' }, h('span', { class: 'quiet' }, 'From'),
        h('ul', {}, ...shown.map((c) => h('li', { title: c.subject }, h('code', {}, c.shortHash), ' ', c.subject)),
          more > 0 && h('li', { class: 'quiet' }, `and ${more} more`))),
      h('details', {}, h('summary', {}, 'What was sent'), h('p', {}, s.sentSummary))),
    h('div', { class: 'row foot' }, count, h('span', { class: 'gap' }), open),
  ];
}

function setup(s: View<'setup'>): Child[] {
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
      h('p', { class: 'title' }, done ? "All set. I'll pop up when you ship something." : s.hasKey && s.folder ? 'One thing to fix first.' : "Hi, I'm Chirp. I'll tell you when your work is worth posting."),
      h('span', { class: 'gap' }), closeButton()),
    h('div', { class: 'field' },
      h('span', { class: 'label' }, 'Project folder'),
      s.folder
        ? h('div', { class: 'row value' }, h('span', { class: 'path', title: s.folder }, h('bdi', {}, s.folder)), h('span', { class: 'gap' }), button('Change', 'secondary', pick))
        : button('Choose folder', 'primary wide', pick),
      !s.folder && h('span', { class: 'hint' }, 'The one with your Git repository in it. I only look inside this folder.')),
    h('div', { class: 'field' },
      h('label', { class: 'label', htmlFor: 'key' }, 'Sarvam key'),
      saved, field,
      !s.hasKey && h('span', { class: 'hint' }, 'Get one at dashboard.sarvam.ai. It stays on this computer.')),
    s.error && h('p', { class: 'problem', role: 'alert' }, s.error),
    done && h('div', { class: 'row foot' }, h('span', { class: 'hint' }, `${HOTKEY} calls me any time.`), h('span', { class: 'gap' }),
      button('Done', 'primary', () => chirp.send({ type: 'close' }))),
  ];
}

function opened(s: View<'opened'>): Child[] {
  const other: Platform = s.platform === 'x' ? 'linkedin' : 'x';
  const [title, body] = s.pasteNeeded
    ? [`${NAME[s.platform]} is open. Press ${PASTE} to paste.`, 'This post is too long to fill in for you, so I put it on your clipboard.']
    : s.platform === 'x'
      ? ['X is open with your post in it.', "It's on your clipboard too."]
      : ['LinkedIn is open with your post in it.', `If the box is empty, press ${PASTE}. It's on your clipboard too.`];
  return [
    h('div', { class: 'row head' }, h('p', { class: 'title', role: 'status' }, title), h('span', { class: 'gap' }), closeButton()),
    h('p', { class: 'body' }, body),
    h('div', { class: 'row foot' }, button(`Post on ${NAME[other]} too`, 'secondary', () => chirp.send({ type: 'choose', platform: other }))),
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
  hidden: 'away', setup: 'idle', nudge: 'idle', drafting: 'thinking', draft: 'idle', opened: 'happy', error: 'sorry',
};
let afterMount: (() => void) | null = null;
let current: UiState['view'] = 'hidden';

function contents(s: Exclude<UiState, { view: 'hidden' }>): Child[] {
  switch (s.view) {
    case 'setup': return setup(s);
    case 'nudge': return nudge(s);
    case 'drafting': return drafting(s);
    case 'draft': return draft(s);
    case 'opened': return opened(s);
    case 'error': return error(s);
  }
}

function render(s: UiState) {
  const wasHidden = current === 'hidden';
  current = s.view;
  bird.mood(MOOD[s.view]);
  if (s.view !== 'nudge') bird.hush();

  if (s.view === 'hidden') {
    // The bubble keeps its content while it shrinks away.
    bubble.classList.add('leaving');
    bubble.inert = true;
    hitTest();
    return;
  }
  afterMount = null;
  const kids = contents(s).filter((k): k is Node | string => !!k);
  bubble.replaceChildren(...kids);
  bubble.dataset.view = s.view;
  bubble.classList.remove('leaving');
  bubble.inert = false;
  bubble.hidden = false;
  if (wasHidden) restart(bubble, 'arriving');
  else restart(bubble, 'changing');
  (afterMount as (() => void) | null)?.();
  if (s.view === 'nudge') void bird.say(s.speech, s.line.length);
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

function hitTest(buttons = 0) {
  // Mid-drag (selecting text) the pointer may leave the bubble; keep the window solid until release.
  if (buttons && interactive) return;
  const el = pointer && document.elementFromPoint(pointer.x, pointer.y);
  const on = current !== 'hidden' && !!el?.closest('#bubble, #bird svg');
  if (on !== interactive) chirp.setInteractive((interactive = on));
}
addEventListener('mousemove', (e) => { pointer = { x: e.clientX, y: e.clientY }; hitTest(e.buttons); });
addEventListener('mouseup', (e) => { pointer = { x: e.clientX, y: e.clientY }; hitTest(); });
document.documentElement.addEventListener('mouseleave', (e) => { if (!e.buttons) { pointer = null; hitTest(); } });

addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && current !== 'hidden') chirp.send({ type: 'close' });
});

chirp.onState(render);
chirp.ready();
