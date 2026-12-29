import type { DeskAction, DeskMedia, DeskState } from './desk-ipc';
import { spokenLine, wholeFrame, type CaptureRegion, type Preset, type Region, type VideoBeat } from './types';
import { creatorSpeed } from './pacing';
import { Tour } from './tour';
import { icon, type IconName } from '../shared/icons';

document.documentElement.toggleAttribute('data-mac', navigator.userAgent.includes('Macintosh'));
const api = window.videoDesk;
const desk = document.querySelector<HTMLElement>('#desk')!;
const heading = document.querySelector<HTMLElement>('#story')!;
const status = document.querySelector<HTMLElement>('#status')!;
const cancel = document.querySelector<HTMLButtonElement>('#cancel')!;
const progress = document.querySelector<HTMLProgressElement>('#progress')!;
const tour = new Tour(document.querySelector<HTMLButtonElement>('#how')!);
let selectedWindow = '';
let region: CaptureRegion = { crop: { ...wholeFrame }, mask: null };
let last: DeskState;
let signature = '';

function title(picture: IconName, text: string) {
  const node = el('h2');
  node.append(icon(picture), text);
  return node;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

/** Names a part of the page for the tour to point at. */
function anchor<T extends HTMLElement>(node: T, name: string) {
  node.dataset.tour = name;
  return node;
}

function row(...nodes: HTMLElement[]) {
  const line = el('div', '', 'actions');
  line.append(...nodes);
  return line;
}

function button(text: string, action: DeskAction, disabled = false, primary = false) {
  const node = el('button', text, primary ? 'primary' : '');
  node.disabled = disabled;
  node.onclick = () => void send(action);
  return node;
}

function glyph(name: IconName, label: string, action: DeskAction, disabled: boolean) {
  const node = button('', action, disabled);
  node.className = 'quiet glyph';
  node.title = label;
  node.setAttribute('aria-label', label);
  node.append(icon(name));
  return node;
}

/** The page is drawn again after every change, so what the user had unfolded is remembered here. */
const unfolded = new Set<string>();
function fold(key: string, className: string, summary: HTMLElement, ...inside: HTMLElement[]) {
  const node = el('details', '', className);
  node.open = unfolded.has(key);
  node.ontoggle = () => { if (node.open) unfolded.add(key); else unfolded.delete(key); };
  node.append(summary, ...inside);
  return node;
}

/** A title with its actions on the other side. */
function bar(...nodes: HTMLElement[]) {
  const line = el('div', '', 'bar');
  line.append(...nodes);
  return line;
}

function checkbox(text: string, value: boolean, change: (checked: boolean) => void) {
  const label = el('label', text);
  const input = el('input');
  input.type = 'checkbox'; input.checked = value;
  input.onchange = () => change(input.checked);
  label.prepend(input);
  return label;
}

function choice(label: string, options: [string, string][], value: string, change?: (selected: string) => void) {
  const node = el('select');
  node.setAttribute('aria-label', label);
  for (const [id, title] of options) { const option = el('option', title); option.value = id; node.append(option); }
  node.value = value;
  if (change) node.onchange = () => change(node.value);
  return node;
}

function thumbnail(url: string, alt: string) {
  const image = el('img');
  image.src = url;
  image.alt = alt;
  return image;
}

function player(url: string) {
  const video = el('video', '', 'preview');
  video.src = url; video.controls = true; video.preload = 'metadata';
  return video;
}

function area(rect: Region, box: HTMLElement) {
  box.style.left = `${rect.x * 100}%`; box.style.top = `${rect.y * 100}%`;
  box.style.width = `${rect.width * 100}%`; box.style.height = `${rect.height * 100}%`;
}

function percentInputs(label: string, rect: Region, updated: () => void) {
  const controls = el('fieldset');
  controls.append(el('legend', label + ' (%)'));
  const fields = (['x', 'y', 'width', 'height'] as const).map((key) => {
    const field = el('input');
    const caption = el('label', key === 'x' ? 'Left' : key === 'y' ? 'Top' : key === 'width' ? 'Width' : 'Height');
    field.type = 'number'; field.min = '0'; field.max = '100'; field.step = '1'; field.value = String(Math.round(rect[key] * 100));
    field.oninput = () => { rect[key] = Number(field.value) / 100; updated(); };
    caption.append(field);
    return caption;
  });
  controls.append(row(...fields));
  return controls;
}

function capture(s: DeskState) {
  const section = anchor(el('section'), 'capture');
  section.append(title('camera', 'Screen capture'));
  if (s.sample) {
    section.append(el('p', 'This is a sample project. Open a real project to capture a window.', 'muted'));
    return section;
  }
  if (s.source) {
    section.append(el('p', `Capturing: ${s.source}`, 'live recording'),
      ...(s.handsFree ? [el('p', s.listening ? 'Microphone listening for “Hey Chirp”' : 'Voice Capture off', s.listening ? 'live recording' : 'live')] : []),
      row(button('Take screenshot', { type: 'still' }), button('Record 8s clip', { type: 'clip' }),
        button('Save recent moment', { type: 'pin' }), button('Pause capture', { type: 'stop' })),
      ...(s.handsFree ? [checkbox('Hands-free Voice Capture', s.listening, (enabled) => void send({ type: 'voice', enabled }))] : []));
    if (s.listening) section.append(el('small', '“Hey Chirp, take a screenshot” or “Hey Chirp, record a clip”'));
    return section;
  }
  section.append(row(button('Find project windows', { type: 'windows' }, s.busy, !s.windows.length)));
  if (!s.windows.length) {
    section.append(el('small', 'Chirp only films the one window you choose.'));
    return section;
  }
  const source = s.windows.find((item) => item.id === selectedWindow);
  section.append(choice('Approved window', [['', 'Select a window'], ...s.windows.map((item): [string, string] => [item.id, item.name])], selectedWindow,
    (value) => { selectedWindow = value; region = { crop: { ...wholeFrame }, mask: null }; render(last, true); }));
  if (!source) return section;
  const frame = el('div', '', 'picker-preview');
  const crop = el('span', '', 'crop'), mask = el('span', '', 'mask');
  const update = () => { area(region.crop, crop); mask.hidden = !region.mask; if (region.mask) area(region.mask, mask); };
  frame.append(thumbnail(source.preview, 'Selected source preview'), crop, mask);
  section.append(frame, fold('crop', '', el('summary', 'Crop the picture'), percentInputs('Capture crop', region.crop, update)),
    checkbox('Mask a private area', !!region.mask, (on) => {
      region.mask = on ? { x: 0.65, y: 0, width: 0.35, height: 0.25 } : null;
      render(last, true);
    }));
  if (region.mask) section.append(percentInputs('Privacy mask', region.mask, update));
  const start = el('button', 'Start capture', 'primary');
  start.disabled = s.busy;
  start.onclick = () => void send({ type: 'start', id: source.id, region: structuredClone(region) });
  section.append(start);
  update();
  return section;
}

function libraryItem(s: DeskState, item: DeskMedia) {
  const summary = el('summary');
  summary.append(thumbnail(item.poster, ''), el('b', item.label),
    el('span', item.review === 'approved' ? 'Approved' : item.review === 'candidate' ? 'To review' : 'Rejected', item.review === 'approved' ? 'badge good' : 'badge'));
  const inside = el('div', '', 'inside');
  inside.append(item.kind === 'clip' ? player(item.url) : thumbnail(item.poster, item.label));
  if (item.kind === 'clip') inside.append(el('small', 'Watch the whole clip before approving it.'));
  if (item.visual) {
    inside.append(el('p', 'GLM: ' + item.visual.summary),
      el('small', `Clef relevance ${Math.round(item.visual.relevance * 100)}%, legibility ${Math.round(item.visual.legibility * 100)}%`));
  }
  const actions = row();
  if (item.review === 'candidate') actions.append(button('Approve', { type: 'approve', id: item.id }, s.busy, true));
  if (s.visualEnabled && item.review === 'approved') actions.append(button('Analyze keyframe with Clef + GLM', { type: 'analyze', id: item.id }, s.busy));
  const remove = button('Remove', { type: 'remove', id: item.id }, s.busy);
  remove.className = 'quiet';
  actions.append(remove);
  inside.append(actions);
  if (s.events.length && !s.sample) {
    const event = choice('Link to project event', [['', 'Link to an event'], ...s.events.map((value): [string, string] => [value.id, value.label])], item.eventId ?? '');
    const relation = choice('How this media relates', [['illustration', 'Illustration'], ['proof', 'Direct evidence'], ['later_demo', 'Later demo']], item.relation ?? 'illustration');
    const attach = el('button', 'Attach');
    attach.disabled = s.busy;
    attach.onclick = () => void send({ type: 'attach', id: item.id, eventId: event.value, relation: relation.value as DeskMedia['relation'] & string });
    inside.append(row(event, relation, attach));
  }
  return fold('shot ' + item.id, 'item', summary, inside);
}

function media(s: DeskState) {
  const section = anchor(el('section'), 'media');
  section.append(bar(title('film', 'Project media'), button('Import', { type: 'import' }, s.busy)));
  if (s.cloud) section.append(
    checkbox('Allow sending approved keyframes to Sarvam', s.visualEnabled, (enabled) => void send({ type: 'visual', enabled })),
    el('small', 'Review the asset and check the frame for private content before analyzing it.'));
  if (!s.media.length) section.append(el('p', 'Your screenshots and clips land here, ready to review.', 'empty'));
  else {
    const list = el('div', '', 'list');
    list.append(...s.media.map((item) => libraryItem(s, item)));
    section.append(list);
  }
  return section;
}

function timeField(label: string, value: number, disabled: boolean) {
  const input = el('input');
  input.type = 'number'; input.min = '0'; input.step = '.1'; input.value = value.toFixed(1); input.disabled = disabled;
  const outer = el('label', label);
  outer.append(input);
  return { outer, input };
}

function beatCard(s: DeskState, beat: VideoBeat, index: number) {
  const card = el('article', '', 'scene');
  if (index === 0) anchor(card, 'scene');
  const locked = s.busy || !!beat.locked;
  const asset = s.media.find((item) => item.id === beat.assetId);
  const shot = el('div', asset ? '' : 'Evidence card', 'shot');
  if (asset) shot.append(thumbnail(asset.poster, asset.label));
  const told = el('div', '', 'told');
  told.append(bar(el('h3', beat.label), row(
    glyph('up', 'Move up', { type: 'move', beatId: beat.id, delta: -1 }, locked || index === 0),
    glyph('down', 'Move down', { type: 'move', beatId: beat.id, delta: 1 }, locked || index === (s.plan?.beats.length ?? 0) - 1),
    glyph('close', 'Remove beat', { type: 'drop', beatId: beat.id }, locked || s.plan?.beats.length === 1))),
  el('p', spokenLine(beat), 'line'));
  if (beat.spoken && beat.spoken !== beat.line) told.append(fold('evidence ' + beat.id, '', el('summary', 'Verified evidence'), el('p', beat.line)));
  const select = choice('Shot for ' + beat.label, [['', 'Evidence card'], ...s.media.filter((item) => item.review === 'approved')
    .map((item): [string, string] => [item.id, item.label])], beat.assetId ?? '',
  (assetId) => void send({ type: 'shot', beatId: beat.id, assetId: assetId || null }));
  select.disabled = locked;
  const length = timeField('Silent duration (s)', beat.seconds / creatorSpeed, locked);
  const start = timeField('In', beat.from, locked), end = timeField('Out', beat.to, locked);
  const spokenWords: string[] = spokenLine(beat).toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const defaultPhrase = asset?.reveal?.words.find((word) => spokenWords.includes(word));
  const mark = timeField('Reveal at source second', beat.reveal?.at ?? asset?.reveal?.at ?? 0, locked);
  mark.input.value = beat.reveal || defaultPhrase ? mark.input.value : '';
  const phraseLabel = el('label', 'Spoken reveal phrase');
  const phrase = el('input');
  phrase.type = 'text'; phrase.maxLength = 80; phrase.disabled = locked;
  phrase.value = beat.reveal?.phrase ?? defaultPhrase ?? '';
  phraseLabel.append(phrase);
  const trim = el('button', 'Apply timing');
  trim.disabled = locked;
  trim.onclick = () => {
    if (asset?.kind === 'clip' && !!mark.input.value !== !!phrase.value.trim()) {
      status.textContent = 'Enter both a reveal time and a spoken phrase.';
      return;
    }
    void send({ type: 'trim', beatId: beat.id, from: Number(start.input.value), to: Number(end.input.value),
      seconds: Math.max(2, Number(length.input.value) * creatorSpeed),
      ...(asset?.kind === 'clip' && mark.input.value && phrase.value.trim() ? { reveal: { at: Number(mark.input.value), phrase: phrase.value.trim() } } : {}) });
  };
  const timing: HTMLElement[] = [row(length.outer, ...(asset?.kind === 'clip' ? [start.outer, end.outer] : [])),
    ...(asset?.kind === 'clip' ? [row(mark.outer, phraseLabel)] : []), trim];
  if (beat.prosody) {
    timing.push(el('small', 'Voice: ' + beat.prosody.clauses.map((clause) => `${clause.pace.toFixed(2)}× · ${clause.pauseAfterMs} ms pause`).join(' → ')));
  }
  const lock = button(beat.locked ? 'Unlock' : 'Lock', { type: 'lock', beatId: beat.id }, s.busy);
  lock.title = beat.locked ? 'Let Regenerate change this scene' : 'Keep this scene when you regenerate';
  told.append(row(select, lock, ...(s.narration === 'recorded' ? [button(s.recorded.includes(beat.id) ? 'Replace recorded take' : 'Attach recorded take',
    { type: 'recorded', beatId: beat.id }, s.busy)] : [])),
  fold('timing ' + beat.id, 'timing', el('summary', 'Timing'), ...timing));
  card.append(shot, told);
  return card;
}

function storyboard(s: DeskState) {
  const section = anchor(el('section'), 'storyboard');
  section.append(s.plan ? bar(title('post', 'Storyboard'),
    anchor(row(button('Preview video', { type: 'preview' }, s.busy, true), button('Export MP4', { type: 'export' }, s.busy || !s.preview)), 'finish')) : title('post', 'Storyboard'));
  const presets: [string, string][] = [['full_project', 'Full Project'], ['build_update', 'Build Update']];
  if (s.sample) section.append(row(...presets.map(([preset, label]) => button(label + ' sample', { type: 'sample', preset: preset as Preset }, s.busy))));
  if (!s.story) {
    section.append(el('p', 'A video starts from a post. Draft one with the penguin, then click Make video on it.', 'empty'));
    return section;
  }
  const preset = choice('Video preset', presets, s.preset, (value) => void send({ type: 'preset', preset: value as Preset }));
  const voice = choice('Narration', [['captions', 'Captions only'], ['stock', s.sample && !s.cloud ? 'Local sample voice' : 'Bulbul creator voice'],
    ['recorded', 'Recorded takes']], s.narration, (mode) => void send({ type: 'narration', mode: mode as DeskState['narration'] }));
  preset.disabled = s.busy; voice.disabled = s.busy;
  section.append(anchor(row(preset, voice, button(s.plan ? 'Regenerate storyboard' : 'Generate storyboard', { type: 'generate' }, s.busy, !s.plan)), 'generate'));
  if (s.plan?.director) section.append(el('small', s.plan.director === 'sarvam-105b'
    ? 'Director: Sarvam 105B' : 'Director: local'));
  if (s.narration === 'stock' && s.cloud) section.append(checkbox('Use Saaras for caption and reveal timing (sends synthesized narration)', s.alignEnabled,
    (enabled) => void send({ type: 'align', enabled })));
  if (s.preview) section.append(player(s.preview));
  if (s.plan) {
    const list = el('div', '', 'list');
    list.append(...s.plan.beats.map((beat, index) => beatCard(s, beat, index)));
    section.append(list);
  } else section.append(el('p', 'Chirp picks the moments, matches your approved shots and writes what the voice says.', 'empty'));
  return section;
}

function render(s: DeskState, force = false) {
  draw(s, force);
  tour.update(s);
}

function draw(s: DeskState, force: boolean) {
  last = s;
  if (selectedWindow && !s.windows.some((item) => item.id === selectedWindow)) selectedWindow = '';
  heading.textContent = [s.sample ? 'Sample project' : '', s.story].filter(Boolean).join(' · ');
  status.textContent = s.status;
  progress.hidden = s.progress === null;
  if (s.progress !== null) progress.value = s.progress;
  cancel.hidden = !s.busy;
  const { status: _, progress: __, ...rest } = s;
  const next = JSON.stringify(rest);
  if (!force && next === signature) return;
  signature = next;
  if (s.empty) { desk.replaceChildren(el('p', 'Choose a Git project in Chirp to begin.', 'empty')); return; }
  const lane = el('div', '', 'lane');
  lane.append(capture(s), media(s));
  desk.replaceChildren(lane, storyboard(s));
}

async function send(action: DeskAction) {
  const state = await api.send(action);
  if (state) render(state);
}

cancel.onclick = () => void send({ type: 'cancel' });
api.subscribe((state) => render(state));
void send({ type: 'state' });
