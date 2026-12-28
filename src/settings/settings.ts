import { CLIP_LENGTHS, DEFAULTS, keysFrom, keysLabel, RANGE, TEXT_SIZES, type Prefs } from '../shared/prefs';
import { h } from '../renderer/dom';
import type { SettingsAction, SettingsView } from '../shared/settings-ipc';

const mac = navigator.userAgent.includes('Macintosh');
const nav = document.querySelector('nav')!;
const main = document.querySelector('main')!;
const send = (a: SettingsAction) => window.settings.send(a);
const set = (prefs: Partial<Prefs>) => send({ type: 'prefs', prefs });

/** Every control registers how to show a new view, so that nothing is rebuilt under the user's fingers. */
const updates: ((v: SettingsView) => void)[] = [];
let lastId = 0;

function row(label: string, hint: string, about: keyof Prefs | 'key' | null, build: (ids: { control: string; label: string; hint: string }) => HTMLElement): HTMLElement {
  const id = `c${++lastId}`;
  const ids = { control: id, label: `${id}-label`, hint: `${id}-hint` };
  const problem = h('p', { class: 'problem', role: 'alert' });
  updates.push((v) => { const text = about && v.problem?.about === about ? v.problem.text : ''; if (problem.textContent !== text) problem.textContent = text; });
  return h('div', { class: 'row' }, h('div', { class: 'text' }, h('label', { id: ids.label, htmlFor: id }, label), hint && h('p', { id: ids.hint, class: 'hint' }, hint), problem), build(ids));
}

type Flag = { [K in keyof Prefs]: Prefs[K] extends boolean ? K : never }[keyof Prefs];
const toggle = (key: Flag, label: string, hint = '') => row(label, hint, key, (ids) => {
  const input = h('input', { id: ids.control, type: 'checkbox', role: 'switch', class: 'switch', 'aria-describedby': ids.hint, onchange: () => set({ [key]: input.checked }) });
  updates.push((v) => { input.checked = v.prefs[key]; });
  return input;
});

const slider = (key: keyof typeof RANGE, label: string, hint = '') => row(label, hint, key, (ids) => {
  const [min, max] = RANGE[key].map((n) => n * 100) as [number, number];
  const out = h('output', { htmlFor: ids.control });
  const input = h('input', { id: ids.control, type: 'range', min, max, step: key === 'volume' ? 10 : 2, 'aria-describedby': ids.hint });
  const show = () => { out.textContent = `${input.value}%`; input.setAttribute('aria-valuetext', `${input.value} percent`); };
  input.oninput = () => { show(); set({ [key]: input.valueAsNumber / 100 }); };
  const back = h('button', { type: 'button', class: 'link', 'aria-label': `Reset ${label.toLowerCase()}`, onclick: () => set({ [key]: DEFAULTS[key] }) }, 'Reset');
  updates.push((v) => {
    if (document.activeElement !== input || Math.round(v.prefs[key] * 100) !== input.valueAsNumber) input.value = String(Math.round(v.prefs[key] * 100));
    back.style.visibility = Math.abs(v.prefs[key] - DEFAULTS[key]) < 0.005 ? 'hidden' : '';
    show();
  });
  return h('div', { class: 'slider' }, input, out, back);
});

function choice<K extends keyof Prefs>(key: K, label: string, hint: string, options: readonly (readonly [Prefs[K], string])[]) {
  return row(label, hint, key, (ids) => {
    const inputs = options.map(([value, name], i) => {
      const input = h('input', { type: 'radio', name: key, id: i ? `${ids.control}-${i}` : ids.control, onchange: () => set({ [key]: value } as Partial<Prefs>) });
      updates.push((v) => { input.checked = v.prefs[key] === value; });
      return h('label', {}, input, h('span', {}, name));
    });
    return h('div', { class: 'choice', role: 'radiogroup', 'aria-labelledby': ids.label, 'aria-describedby': ids.hint }, ...inputs);
  });
}

const shortcut = (key: 'tellKeys' | 'clipKeys', label: string, hint: string) => row(label, hint, key, (ids) => {
  let listening = false;
  let now = '';
  const button = h('button', { type: 'button', id: ids.control, class: 'keys', 'aria-describedby': ids.hint });
  const show = () => { button.textContent = listening ? 'Press the new keys' : now; button.classList.toggle('on', listening); button.setAttribute('aria-label', listening ? 'Press the new keys, or Escape' : `${label}: ${now}. Change`); };
  button.onclick = () => { listening = true; show(); };
  button.onblur = () => { listening = false; show(); };
  button.onkeydown = (e) => {
    if (!listening || e.key === 'Tab') return;
    e.preventDefault();
    if (e.key === 'Escape') { listening = false; return show(); }
    const keys = keysFrom(e, mac);
    if (!keys) return;
    listening = false;
    set({ [key]: keys });
    show();
  };
  updates.push((v) => { now = keysLabel(v.prefs[key], mac); show(); });
  return button;
});

const action = (label: string, hint: string, name: string, type: 'folder' | 'tour') =>
  row(label, hint, null, (ids) => h('button', { type: 'button', id: ids.control, class: 'plain', onclick: () => send({ type }) }, name));

/** Shown only while `when` says so. */
function only(when: (v: SettingsView) => boolean, el: HTMLElement): HTMLElement {
  updates.push((v) => { el.hidden = !when(v); });
  return el;
}

function folderRow() {
  const el = action('Project folder', '-', 'Change', 'folder');
  const hint = el.querySelector('.hint')!;
  updates.push((v) => { hint.textContent = v.folder ?? 'None yet. You can drop one on the penguin at any time.'; el.querySelector('button')!.textContent = v.folder ? 'Change' : 'Choose'; });
  return el;
}

function memoryRow() {
  let folder: string | null = null;
  const section = row('Project memory',
    'Builds a local project history. When enabled, Chirp sends bounded, redacted commit excerpts and saved answers to Sarvam for analysis.',
    null, (ids) => {
      const status = h('p', { class: 'hint', 'aria-live': 'polite' });
      const input = h('input', { id: ids.control, type: 'checkbox', role: 'switch', class: 'switch', 'aria-describedby': ids.hint,
        onchange: () => { if (folder) send({ type: 'memory', folder, enabled: input.checked }); } });
      const retry = h('button', { type: 'button', class: 'link', onclick: () => { if (folder) send({ type: 'memory-retry', folder }); } }, 'Retry now');
      updates.push((v) => {
        folder = v.folder;
        input.checked = v.memory.enabled;
        input.disabled = !v.memory.available || v.memory.busy || (!v.memory.enabled && v.key !== 'saved');
        status.textContent = v.memory.issue ?? (v.memory.busy ? 'Preparing project memory…' : '');
        retry.hidden = !(v.memory.enabled && v.memory.issue) || v.memory.busy || v.key !== 'saved';
      });
      return h('div', {}, input, status, retry);
    });
  return only((v) => !v.pretend && !!v.folder, section);
}

const keyRow = () => row('Sarvam key', '-', 'key', (ids) => {
  const input = h('input', { id: ids.control, type: 'password', autocomplete: 'off', spellcheck: false, placeholder: 'Paste a key', 'aria-describedby': ids.hint });
  const save = () => { if (input.value.trim()) { send({ type: 'key', key: input.value }); input.value = ''; } else input.focus(); };
  input.onkeydown = (e) => { if (e.key === 'Enter') save(); };
  updates.push((v) => {
    document.getElementById(ids.hint)!.textContent = v.key === 'saved' ? 'Saved on this computer. Paste another one to replace it.' : v.key === 'sample' ? 'Running on sample text. Paste a key to hear the real thing.' : 'Chirp needs one to listen, talk and write.';
  });
  return h('div', { class: 'group' }, input, h('button', { type: 'button', class: 'plain', onclick: save }, 'Save'), h('button', { type: 'button', class: 'link', onclick: () => send({ type: 'get-key' }) }, 'Get one'));
});

const loginRow = () => only((v) => v.login !== null, row(mac ? 'Start at login' : 'Start with Windows', '', null, (ids) => {
  const input = h('input', { id: ids.control, type: 'checkbox', role: 'switch', class: 'switch', onchange: () => send({ type: 'login', on: input.checked }) });
  updates.push((v) => { input.checked = v.login === true; });
  return input;
}));

const suffixRow = () => row('End every post with', 'Handles and hashtags. Leave it empty for none.', 'suffix', (ids) => {
  const input = h('input', { id: ids.control, type: 'text', maxLength: 150, spellcheck: false, 'aria-describedby': ids.hint, onchange: () => set({ suffix: input.value.trim() }) });
  updates.push((v) => { if (document.activeElement !== input) input.value = v.prefs.suffix; });
  return input;
});

const minutes = CLIP_LENGTHS.map((s) => [s, s === 60 ? '1 min' : `${s} s`] as const);
const SECTIONS: [string, HTMLElement[]][] = [
  ['Look', [
    slider('size', 'Penguin size', 'Awake, while it talks to you.'),
    slider('napSize', 'Sleeping size', 'Compared to awake. Watch the penguin while you move this.'),
    toggle('nap', mac ? 'Nap on the Dock' : 'Nap on the taskbar', 'Off, it hides completely until it has something to say.'),
    only((v) => v.moved, row('Position', 'Drag the penguin along the edge to move it.', null, (ids) => h('button', { type: 'button', id: ids.control, class: 'plain', onclick: () => send({ type: 'reset-spot' }) }, 'Put it back'))),
  ]],
  ['Accessibility', [
    choice('text', 'Text size', 'For the bubble and this window.', TEXT_SIZES.map((t) => [t, ['Normal', 'Large', 'Largest'][TEXT_SIZES.indexOf(t)]!] as const)),
    toggle('contrast', 'Stronger contrast', 'Darker text and clear outlines around everything you can click.'),
    toggle('calm', 'Less movement', "No hopping, bobbing or sliding. It's always on when your computer asks for reduced motion."),
  ]],
  ['Voice', [
    choice('language', 'Chirp speaks', '', [['hinglish', 'Hinglish'], ['english', 'English']]),
    toggle('voice', 'Speak out loud', 'The words are always in the bubble too.'),
    slider('volume', 'Volume'),
  ]],
  ['Nudges', [
    choice('often', 'How often it speaks up', 'At most every 10 minutes, 30 minutes or 2 hours.', [['more', 'More'], ['normal', 'Normal'], ['less', 'Less']]),
    toggle('pushy', 'Get pushier', 'Each time you put a post off, the penguin gets more annoyed. Off, it stays polite.'),
  ]],
  ['Clips', [
    toggle('replay', 'Instant replay', 'Keeps the last moments of your screen in memory. Nothing is saved until something happens.'),
    choice('clipSeconds', 'Clip length', '', minutes),
    toggle('candid', 'Save clips by itself', 'When Chirp asks about a moment. Off, only your shortcut saves one.'),
    row('Your clips', 'Ordinary video files, only on this computer.', null, (ids) => h('button', { type: 'button', id: ids.control, class: 'plain', onclick: () => send({ type: 'clips' }) }, 'Open folder')),
    row('Project video', 'Choose a window, capture footage, or review project media.', null, (ids) =>
      h('button', { type: 'button', id: ids.control, class: 'plain', onclick: () => send({ type: 'video-studio' }) }, 'Open Video studio')),
  ]],
  ['Shortcuts', [
    shortcut('tellKeys', 'Tell Chirp something', 'Click the button, then press the keys you want.'),
    shortcut('clipKeys', 'Save the last moments', 'Works while instant replay is on.'),
  ]],
  ['Posts', [suffixRow(), toggle('screenshots', 'Offer a screenshot', 'Takes one of your main screen when it suggests a post. You see it before anything is posted.')]],
  ['Project', [
    only((v) => !v.pretend, folderRow()), only((v) => !v.pretend, keyRow()), memoryRow(), loginRow(),
    action('Tour', 'One minute through everything Chirp does.', 'Take the tour', 'tour'),
    row('Start fresh', 'Puts every setting back. Your folder, key, diary and clips stay.', null, (ids) => {
      const button = h('button', { type: 'button', id: ids.control, class: 'plain', onclick: () => {
        if (!button.dataset.sure) { button.dataset.sure = 'yes'; button.textContent = 'Reset everything?'; return; }
        send({ type: 'reset' });
        button.blur();
      }, onblur: () => { delete button.dataset.sure; button.textContent = 'Reset settings'; } }, 'Reset settings');
      return button;
    }),
  ]],
];

const links = SECTIONS.map(([name, rows], i) => {
  const section = h('section', { id: `s${i}`, 'aria-labelledby': `h${i}` }, h('h2', { id: `h${i}` }, name), ...rows);
  main.append(section);
  const link = h('button', { type: 'button', onclick: () => { section.scrollIntoView({ behavior: document.documentElement.dataset.calm !== undefined || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); } }, name);
  nav.append(link);
  return { link, section };
});
const mark = () => {
  const end = main.scrollTop + main.clientHeight >= main.scrollHeight - 4;
  const at = end ? links.at(-1)! : links.findLast((l) => l.section.offsetTop <= main.scrollTop + 60) ?? links[0]!;
  for (const l of links) { if (l === at) l.link.setAttribute('aria-current', 'true'); else l.link.removeAttribute('aria-current'); }
};
main.addEventListener('scroll', mark, { passive: true });
mark();

window.settings.onView((v) => {
  const root = document.documentElement;
  root.style.setProperty('--text', String(v.prefs.text));
  root.toggleAttribute('data-calm', v.prefs.calm);
  root.toggleAttribute('data-contrast', v.prefs.contrast);
  for (const update of updates) update(v);
});
