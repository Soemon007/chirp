import { BrowserWindow, screen } from 'electron';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadGlass, PLAIN_RADIUS, RADIUS } from './glass';
import type { GlassRect, NestView, UiState } from '../shared/ipc';

const mac = process.platform === 'darwin';
const WIDTH = 440;
const HEIGHT = 720;
/** While waiting for a folder the window takes every click, so it is no taller than it needs to be. */
const DROP_HEIGHT = 560;
/** Where the penguin's middle is inside the window. */
const BIRD_X = 341;
/** How far the nest reaches down behind the Dock, so that it stands on it whatever the Dock's exact edge is. */
const SINK = 22;
/** Long enough for the penguin to duck back down before the window goes away. */
const EXIT_MS = 420;
/** Views with something to type in, or that the user has already clicked into. */
const FOCUSABLE = new Set<UiState['view']>(['setup', 'drafting', 'draft', 'diary']);
const wantsKeyboard = (s: UiState) => FOCUSABLE.has(s.view) || (s.view === 'ask' && (s.logged || s.phase !== 'question'));

/** The transparent strip that the penguin, its nest and the bubble live in. */
export class PerchWindow {
  readonly win: BrowserWindow;
  /** macOS only: a frosted window that follows the bubble, because only a whole window can be frosted. */
  private readonly glass: BrowserWindow | null;
  private hideTimer: NodeJS.Timeout | undefined;
  private state: UiState = { view: 'hidden' };
  private nestView: NestView = { name: null, nap: false, sink: 0, glass: 0 };
  private dragFrom: number | null = null;

  /** `spot` is where the penguin stands, from 0 (left) to 1 (right); null until the user has moved it. */
  constructor(private spot: number | null, private readonly dock: number, private readonly onMoved: (spot: number) => void) {
    this.win = new BrowserWindow({
      ...this.bounds(),
      show: false, frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false, thickFrame: false,
      resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
      skipTaskbar: true, focusable: false, alwaysOnTop: true, acceptFirstMouse: true, title: 'Chirp', enableLargerThanScreen: true,
      // Tool windows stay out of Alt-Tab; panels do the same job on macOS.
      ...(process.platform === 'win32' ? { type: 'toolbar' } : mac ? { type: 'panel' } : {}),
      webPreferences: {
        preload: join(__dirname, 'preload.js'),
        contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false,
        autoplayPolicy: 'no-user-gesture-required', backgroundThrottling: false, spellcheck: true,
      },
    });
    const frosted = loadGlass();
    this.glass = mac ? new BrowserWindow({
      show: false, frame: false, type: 'panel', hasShadow: false,
      ...(frosted ? { transparent: true, backgroundColor: '#00000000' } : { vibrancy: 'popover' as const, visualEffectState: 'active' as const }),
      resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
      skipTaskbar: true, focusable: false, title: 'Chirp', width: 10, height: 10, minWidth: 1, minHeight: 1, opacity: 0,
      webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
    }) : null;
    if (this.glass) {
      this.glass.setIgnoreMouseEvents(true);
      frosted?.(this.glass);
      this.nestView.glass = frosted ? RADIUS : PLAIN_RADIUS;
    }

    const { win } = this;
    this.raise();
    this.overFullScreen(false);
    this.setInteractive(false);

    const wc = win.webContents;
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('will-navigate', (e) => e.preventDefault());
    wc.on('will-attach-webview', (e) => e.preventDefault());
    // Only the microphone, and only for an answer. Never the camera.
    wc.session.setPermissionRequestHandler((asker, permission, done, details) => {
      const media = 'mediaTypes' in details ? details.mediaTypes : undefined;
      done(asker === wc && permission === 'media' && media?.length === 1 && media[0] === 'audio');
    });
    wc.on('render-process-gone', () => win.reload());

    const place = () => { this.place(); this.sync(); };
    screen.on('display-metrics-changed', place);
    screen.on('display-added', place);
    screen.on('display-removed', place);
    void win.loadURL(pathToFileURL(join(__dirname, 'renderer', 'index.html')).href);
  }

  /** Clicks outside the bubble and penguin go to whatever is underneath. */
  setInteractive(on: boolean) {
    if (on) this.win.setIgnoreMouseEvents(false);
    else this.win.setIgnoreMouseEvents(true, { forward: true });
  }

  /** The folder the penguin lives in, and whether it stays there between nudges. */
  nest(name: string | null, nap: boolean) {
    this.nestView = { ...this.nestView, name, nap };
    if (this.resting && !this.win.isVisible()) this.appear();
    if (!this.resting && this.state.view === 'hidden') this.disappear();
    this.sync();
  }

  push(state: UiState) {
    this.state = state;
    clearTimeout(this.hideTimer);
    this.overFullScreen(state.view !== 'hidden');
    if (state.view === 'hidden') {
      this.setInteractive(false);
      this.setFocusable(false);
      if (this.resting) this.place();
      else this.disappear();
    } else {
      this.place();
      if (!this.win.isVisible()) this.appear();
      if (wantsKeyboard(state)) this.focus();
      else if (state.view === 'nudge' || state.view === 'ask') this.setFocusable(false);
    }
    this.sync();
  }

  /** Sends the current state again, e.g. once the page has loaded. */
  sync() {
    this.nestView.sink = this.onDock() ? SINK : 0;
    this.win.webContents.send('chirp:nest', this.nestView);
    this.win.webContents.send('chirp:state', this.state);
  }

  /** Hands the keyboard to the bubble. Only in response to the user. */
  focus() {
    this.setFocusable(true);
    if (!this.win.isFocused()) this.win.focus();
  }

  /** Puts the frosted window behind the bubble, frame by frame while it moves. Null when there is no bubble. */
  frost(r: GlassRect | null) {
    const { glass } = this;
    if (!glass) return;
    if (!r || r.opacity <= 0.02 || !this.win.isVisible()) {
      if (glass.isVisible()) { glass.setOpacity(0); glass.hide(); }
      return;
    }
    const at = this.win.getBounds();
    glass.setBounds({ x: at.x + Math.round(r.x), y: at.y + Math.round(r.y), width: Math.max(1, Math.round(r.width)), height: Math.max(1, Math.round(r.height)) });
    glass.setOpacity(Math.min(1, r.opacity));
    if (!glass.isVisible()) glass.showInactive();
  }

  /** The user drags the penguin along the edge. `dx` counts from where the drag began; null ends it. */
  drag(dx: number | null) {
    const { x } = this.win.getBounds();
    if (dx === null) {
      if (this.dragFrom !== null) this.onMoved(this.spot!);
      this.dragFrom = null;
      return;
    }
    this.dragFrom ??= x;
    const { bounds } = screen.getPrimaryDisplay();
    this.spot = Math.min(1, Math.max(0, (this.dragFrom + dx + BIRD_X - bounds.x) / bounds.width));
    this.place();
  }

  private get resting() { return this.nestView.nap && this.nestView.name !== null; }

  private appear() {
    clearTimeout(this.hideTimer);
    this.place();
    this.win.showInactive(); // Never takes focus from the editor.
    this.raise();
  }

  private disappear() {
    clearTimeout(this.hideTimer);
    this.hideTimer = setTimeout(() => this.win.hide(), EXIT_MS);
  }

  private raise() {
    // Below the Dock on a Mac, so the penguin sits behind its edge; above the taskbar on Windows.
    this.win.setAlwaysOnTop(true, mac ? 'floating' : 'screen-saver', mac ? 1 : 0);
    this.glass?.setAlwaysOnTop(true, 'floating', 0);
  }

  /** Speaking, it shows up over a full-screen app; napping, it stays out of the film. */
  private overFullScreen(on: boolean) {
    if (!mac) return;
    for (const w of [this.win, this.glass]) w?.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: on, skipTransformProcessType: true });
  }

  private setFocusable(on: boolean) {
    if (this.win.isFocusable() === on) return;
    this.win.setFocusable(on);
    // Windows ties the taskbar button to focusability.
    this.win.setSkipTaskbar(true);
  }

  private place() {
    const next = this.bounds();
    const now = this.win.getBounds();
    if (next.x !== now.x || next.y !== now.y || next.width !== now.width || next.height !== now.height) this.win.setBounds(next);
  }

  /** False when the Dock is hidden or on a side; the nest then stands on the bottom of the screen. */
  private onDock(): boolean {
    const d = screen.getPrimaryDisplay();
    return mac && d.workArea.y + d.workArea.height < d.bounds.y + d.bounds.height - 8;
  }

  private bounds() {
    const { workArea: a, bounds: b } = screen.getPrimaryDisplay();
    const width = Math.min(WIDTH, a.width);
    const waiting = this.state?.view === 'setup' && !this.state.folder;
    const height = Math.min(waiting ? DROP_HEIGHT : HEIGHT, a.height) + (this.onDock() ? SINK : 0);
    const bottom = a.y + a.height + (this.onDock() ? SINK : 0);

    let x = a.x + a.width - width; // the corner by the clock
    if (this.spot !== null) x = b.x + this.spot * b.width - BIRD_X;
    else if (this.onDock()) x = b.x + b.width / 2 + Math.max(60, this.dock / 2 - 130) - BIRD_X;
    x = Math.round(Math.min(a.x + a.width - width, Math.max(a.x, x)));
    return { x, y: bottom - height, width, height };
  }
}
