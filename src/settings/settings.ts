import { CLIP_LENGTHS, DEFAULTS, keysFrom, keysLabel, RANGE, TEXT_SIZES, type Prefs } from '../shared/prefs';
import { h } from '../renderer/dom';
import { icon, type IconName } from '../shared/icons';
import type { SettingsAction, SettingsView } from '../shared/settings-ipc';

const mac = navigator.userAgent.includes('Macintosh');
document.documentElement.toggleAttribute('data-mac', mac);
document.documentElement.toggleAttribute('data-windows', navigator.userAgent.includes('Windows'));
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
  return h('div', { class: hint ? 'row' : 'row short' }, h('div', { class: 'text' }, h('label', { id: ids.label, htmlFor: id }, label), hint && h('p', { id: ids.hint, class: 'hint' }, hint), problem), build(ids));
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
  return h('div', { class: 'slider' }, back, input, out);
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

/** The folder Chirp lives in, first on the page because nothing works without it. */
function folderRow() {
  const picture = h('div', { class: 'folder-icon', 'aria-hidden': 'true' });
  picture.append(icon('folder'));
  const name = h('p', { class: 'folder-name' });
  const path = h('bdi');
  const where = h('p', { class: 'folder-path' }, path);
  const change = h('button', { type: 'button', class: 'plain', onclick: () => send({ type: 'folder' }) });
  updates.push((v) => {
    name.textContent = v.folder?.split(/[\\/]/).filter(Boolean).at(-1) ?? 'No project folder yet';
    // The line runs from the right so a long path loses its start; the mark keeps the first slash in front.
    path.textContent = v.folder ? `\u200e${v.folder}` : 'Choose the folder with your Git repository, or drop it on the penguin.';
    where.title = v.folder ?? '';
    where.classList.toggle('empty', !v.folder);
    picture.classList.toggle('empty', !v.folder);
    change.textContent = v.folder ? 'Change folder' : 'Choose folder';
    change.className = v.folder ? 'plain' : 'primary';
  });
  return h('div', { class: 'row folder' }, picture, h('div', { class: 'text' }, name, where), change);
}

function memoryRow() {
  let folder: string | null = null;
  let note: HTMLElement | null = null;
  const section = row('Project memory',
    'Builds a history of your project on this computer, so that posts can draw on it. To do that, Chirp sends short, redacted commit excerpts and your saved answers to Sarvam.',
    null, (ids) => {
      const status = h('p', { class: 'hint', 'aria-live': 'polite' });
      const input = h('input', { id: ids.control, type: 'checkbox', role: 'switch', class: 'switch', 'aria-describedby': ids.hint,
        onchange: () => { if (folder) send({ type: 'memory', folder, enabled: input.checked }); } });
      const retry = h('button', { type: 'button', class: 'link', onclick: () => { if (folder) send({ type: 'memory-retry', folder }); } }, 'Retry now');
      updates.push((v) => {
        folder = v.folder;
        input.checked = v.memory.enabled;
        input.disabled = !v.memory.available || v.memory.busy || (!v.memory.enabled && v.key !== 'saved');
        note!.hidden = !v.memory.issue && !v.memory.busy;
        status.classList.toggle('bad', !!v.memory.issue);
        status.textContent = v.memory.issue ?? (v.memory.busy ? 'Preparing project memory…' : '');
        retry.hidden = !(v.memory.enabled && v.memory.issue) || v.memory.busy || v.key !== 'saved';
      });
      note = h('div', { class: 'note' }, status, retry);
      return input;
    });
  section.append(note!);
  return only((v) => !v.pretend && !!v.folder, section);
}

const keyRow = () => row('Sarvam key', '-', 'key', (ids) => {
  const input = h('input', { id: ids.control, type: 'password', autocomplete: 'off', spellcheck: false, placeholder: 'Paste a key', 'aria-describedby': ids.hint });
  const save = () => { if (input.value.trim()) { send({ type: 'key', key: input.value }); input.value = ''; } else input.focus(); };
  input.onkeydown = (e) => { if (e.key === 'Enter') save(); };
  const badge = h('span', { class: 'badge' });
  const submit = h('button', { type: 'button', class: 'plain', onclick: save }, 'Save');
  updates.push((v) => {
    const label = document.getElementById(ids.label)!;
    if (!badge.isConnected) label.after(badge);
    badge.textContent = v.key === 'saved' ? 'Saved' : v.key === 'sample' ? 'Sample text' : 'Needed';
    badge.classList.toggle('good', v.key === 'saved');
    submit.className = v.key === 'saved' ? 'plain' : 'primary';
    document.getElementById(ids.hint)!.textContent = v.key === 'saved' ? 'Saved on this computer. Paste another one to replace it.' : v.key === 'sample' ? 'Running on sample text. Paste a key to hear the real thing.' : 'Chirp needs one to listen, talk and write.';
  });
  return h('div', { class: 'group' }, input, submit, h('button', { type: 'button', class: 'link', onclick: () => send({ type: 'get-key' }) }, 'Get a key'));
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
const SECTIONS: [name: string, icon: IconName, about: string, rows: HTMLElement[]][] = [
  ['Project', 'folder', 'The folder Chirp lives in, and the key it writes with.', [
    only((v) => !v.pretend, folderRow()), only((v) => !v.pretend, keyRow()), memoryRow(),
  ]],
  ['Penguin', 'bird', 'How it looks, and where it sits.', [
    slider('size', 'Penguin size', 'Awake, while it talks to you.'),
    slider('napSize', 'Sleeping size', 'Compared to awake. Watch the penguin while you move this.'),
    toggle('nap', mac ? 'Nap on the Dock' : 'Nap on the taskbar', 'Off, it hides completely until it has something to say.'),
    only((v) => v.moved, row('Position', 'Drag the penguin along the edge to move it.', null, (ids) => h('button', { type: 'button', id: ids.control, class: 'plain', onclick: () => send({ type: 'reset-spot' }) }, 'Put it back'))),
  ]],
  ['Voice', 'voice', 'What Chirp sounds like, and what it listens for.', [
    choice('language', 'Chirp speaks', '', [['hinglish', 'Hinglish'], ['english', 'English']]),
    choice('hears', 'You answer in', 'For spoken answers. English words in between are fine.', [['hindi', 'Hindi or English'], ['tamil', 'Tamil'], ['marathi', 'Marathi']]),
    toggle('voice', 'Speak out loud', 'The words are always in the bubble too.'),
    slider('volume', 'Volume'),
  ]],
  ['Nudges', 'bell', 'When Chirp speaks up.', [
    choice('often', 'How often it speaks up', 'At most every 10 minutes, 30 minutes or 2 hours.', [['more', 'More'], ['normal', 'Normal'], ['less', 'Less']]),
    toggle('pushy', 'Get pushier', 'Each time you put a post off, the penguin gets more annoyed. Off, it stays polite.'),
  ]],
  ['Clips', 'film', 'Short recordings of your screen, kept on this computer.', [
    toggle('replay', 'Instant replay', 'Keeps the last moments of your screen in memory. Nothing is saved until something happens.'),
    choice('clipSeconds', 'Clip length', '', minutes),
    toggle('candid', 'Save clips by itself', 'When Chirp asks about a moment. Off, only your shortcut saves one.'),
    row('Your clips', 'Ordinary video files, only on this computer.', null, (ids) => h('button', { type: 'button', id: ids.control, class: 'plain', onclick: () => send({ type: 'clips' }) }, 'Open folder')),
    row('Project video', 'Choose a window, capture footage, or review project media.', null, (ids) =>
      h('button', { type: 'button', id: ids.control, class: 'plain', onclick: () => send({ type: 'video-studio' }) }, 'Open Video studio')),
  ]],
  ['Posts', 'post', 'What goes into every draft.', [
    suffixRow(), toggle('screenshots', 'Offer a screenshot', 'Takes one of your main screen when it suggests a post. You see it before anything is posted.'),
  ]],
  ['Shortcuts', 'keys', 'Work in any app, while Chirp is running.', [
    shortcut('tellKeys', 'Tell Chirp something', 'Click the button, then press the keys you want.'),
    shortcut('clipKeys', 'Save the last moments', 'Works while instant replay is on.'),
  ]],
  ['Accessibility', 'access', 'Make Chirp easier to see and calmer to use.', [
    choice('text', 'Text size', 'For the bubble and this window.', TEXT_SIZES.map((t) => [t, ['Normal', 'Large', 'Largest'][TEXT_SIZES.indexOf(t)]!] as const)),
    toggle('contrast', 'Stronger contrast', 'Darker text and clear outlines around everything you can click.'),
    toggle('calm', 'Less movement', "No hopping, bobbing or sliding. It's always on when your computer asks for reduced motion."),
  ]],
  ['General', 'general', 'Startup, the tour and a clean slate.', [
    loginRow(),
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

/** The sidebar's headings, by the section that each comes before. */
const GROUPS: Record<number, string> = { 0: 'Chirp', 3: 'While you build', 6: 'This computer' };

const links = SECTIONS.map(([name, picture, about, rows], i) => {
  if (GROUPS[i]) nav.append(h('p', { 'aria-hidden': 'true' }, GROUPS[i]));
  const section = h('section', { id: `s${i}`, 'aria-labelledby': `h${i}` },
    h('header', {}, h('h2', { id: `h${i}` }, name), h('p', { class: 'hint' }, about)), h('div', { class: 'card' }, ...rows));
  main.append(section);
  const link = h('button', { type: 'button', title: name, onclick: () => show(i) }, icon(picture), h('span', {}, name));
  nav.append(link);
  return { link, section };
});
function show(at: number) {
  links.forEach(({ link, section }, i) => {
    section.hidden = i !== at;
    if (i === at) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
  });
  main.scrollTop = 0;
}
nav.addEventListener('keydown', (e) => {
  const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
  const at = links.findIndex(({ link }) => link === document.activeElement);
  if (!step || at < 0) return;
  e.preventDefault();
  const next = Math.min(links.length - 1, Math.max(0, at + step));
  show(next);
  links[next]!.link.focus();
});
show(0);

window.settings.onView((v) => {
  const root = document.documentElement;
  root.style.setProperty('--text', String(v.prefs.text));
  root.toggleAttribute('data-calm', v.prefs.calm);
  root.toggleAttribute('data-contrast', v.prefs.contrast);
  for (const update of updates) update(v);
});
