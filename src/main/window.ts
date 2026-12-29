import { BrowserWindow, screen } from 'electron';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { GlassRect, Look, NestView, UiState, Utterance } from '../shared/ipc';

const mac = process.platform === 'darwin';
const WIDTH = 440;
const HEIGHT = 720;
/** While waiting for a folder the window takes every click, so it is no taller than it needs to be. */
const DROP_HEIGHT = 560;
/** Between the window's right edge and the bubble, and from there to the penguin's middle at normal size. */
const MARGIN = 20;
const BIRD_MIDDLE = 79;
/** How often to look whether the pointer is over the penguin. A folder that is being dragged gives no other sign. */
const LOOK_MS = 130;
const POSE_MS = 1600;
/** How far the nest reaches down behind the Dock, so that it stands on it whatever the Dock's exact edge is. */
const SINK = 22;
/** Long enough for the penguin to duck back down before the window goes away. */
const EXIT_MS = 420;
/** Views with something to type in, or that the user has already clicked into. */
const FOCUSABLE = new Set<UiState['view']>(['welcome', 'tour', 'demo', 'demo-stage', 'setup', 'post-scope', 'drafting', 'draft', 'diary']);
const wantsKeyboard = (s: UiState) => FOCUSABLE.has(s.view) || (s.view === 'ask' && (s.logged || s.phase !== 'question'));

/** The frosted window has the system's own corners, which are tighter than the bubble's. This much smaller, it stays inside them. */
const GLASS_INSET = 3;

/** The transparent strip that the penguin, its nest and the bubble live in. */
export class PerchWindow {
  readonly win: BrowserWindow;
  /** macOS only: a frosted window that follows the bubble, because the system can only frost a whole window. */
  readonly glass: BrowserWindow | null;
  private frosted: GlassRect | null = null;
  private hideTimer: NodeJS.Timeout | undefined;
  private state: UiState = { view: 'hidden' };
  private nestView: NestView;
  private poseTimer: NodeJS.Timeout | undefined;
  private pageWantsMouse = false;
  private overBird = false;
  private dragFrom: number | null = null;

  /** `spot` is where the penguin stands, from 0 (left) to 1 (right); null until the user has moved it. */
  constructor(private spot: number | null, private readonly dock: number, private readonly onMoved: (spot: number) => void, look: Look) {
    this.nestView = { name: null, nap: false, sink: 0, replay: 'off', look, pose: false, glass: mac, demo: null };
    this.glass = mac ? new BrowserWindow({
      width: 1, height: 1, minWidth: 1, minHeight: 1, show: false, frame: false, hasShadow: false, opacity: 0,
      vibrancy: 'popover', visualEffectState: 'active', backgroundColor: '#00000000',
      resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
      skipTaskbar: true, focusable: false, alwaysOnTop: true, type: 'panel', title: 'Chirp',
      webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
    }) : null;
    this.glass?.setIgnoreMouseEvents(true);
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
    wc.on('render-process-gone', () => { this.frost(null); win.reload(); });
    win.on('hide', () => this.frost(null));

    const looking = setInterval(() => this.lookForPointer(), LOOK_MS);
    const place = () => { this.place(); this.sync(); };
    const displays = ['display-metrics-changed', 'display-added', 'display-removed'] as const;
    for (const event of displays) screen.on(event as 'display-added', place);
    // While quitting, the screen can still report a change after the window is gone.
    win.on('closed', () => {
      clearInterval(looking);
      this.glass?.destroy();
      for (const event of displays) screen.off(event as 'display-added', place);
    });
    void win.loadURL(pathToFileURL(join(__dirname, 'renderer', 'index.html')).href);
  }

  /** Puts the frosted window behind the bubble. Null when there is no bubble. */
  frost(at: GlassRect | null) {
    this.frosted = at;
    const { glass, win } = this;
    if (!glass || glass.isDestroyed()) return;
    if (!at || at.opacity < 0.02 || win.isDestroyed() || !win.isVisible()) {
      if (glass.isVisible()) { glass.setOpacity(0); glass.hide(); }
      return;
    }
    const b = win.getBounds();
    const size = (n: number) => Math.max(1, Math.round(n) - 2 * GLASS_INSET);
    glass.setBounds({ x: b.x + Math.round(at.x) + GLASS_INSET, y: b.y + Math.round(at.y) + GLASS_INSET, width: size(at.width), height: size(at.height) });
    glass.setOpacity(Math.min(1, at.opacity));
    if (!glass.isVisible()) glass.showInactive();
  }

  /** Clicks outside the bubble and penguin go to whatever is underneath. */
  setInteractive(on: boolean) {
    this.pageWantsMouse = on;
    this.catchMouse();
  }

  private catchMouse() {
    if (this.pageWantsMouse || this.overBird) this.win.setIgnoreMouseEvents(false);
    else this.win.setIgnoreMouseEvents(true, { forward: true });
  }

  /** A window that lets clicks through never hears of a drag, so the penguin itself has to be solid before one arrives. */
  private lookForPointer() {
    if (!this.win.isVisible()) return;
    const { x, y } = screen.getCursorScreenPoint();
    const b = this.win.getBounds();
    const { size, napSize } = this.nestView.look;
    const scale = size * (this.state.view === 'hidden' ? napSize : 1);
    const on = Math.abs(x - (b.x + this.birdX(b.width))) < 72 * scale && y < b.y + b.height && y > b.y + b.height - this.nestView.sink - (this.state.view === 'hidden' ? 112 : 140) * scale;
    if (on === this.overBird) return;
    this.overBird = on;
    this.catchMouse();
  }

  private birdX(width: number) { return width - MARGIN - BIRD_MIDDLE * this.nestView.look.size; }

  /** The folder the penguin lives in, and whether it stays there between nudges. */
  nest(name: string | null, nap: boolean, demo: string | null = null) {
    this.nestView = { ...this.nestView, name, nap, demo };
    if (this.resting && !this.win.isVisible()) this.appear();
    if (!this.resting && this.state.view === 'hidden') this.disappear();
    this.sync();
  }

  /** Follows the settings. `pose` wakes it for a moment, to show how large it is awake. */
  look(look: Look, pose = false) {
    clearTimeout(this.poseTimer);
    this.nestView = { ...this.nestView, look, pose };
    if (pose) this.poseTimer = setTimeout(() => { this.nestView.pose = false; this.sync(); }, POSE_MS);
    this.place();
    this.sync();
  }

  /** Back to where it stood before the user moved it. */
  resetSpot() {
    this.spot = null;
    this.place();
  }

  replay(replay: NestView['replay']) {
    this.nestView = { ...this.nestView, replay };
    this.win.webContents.send('chirp:nest', this.nestView);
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

  say(u: Utterance) { this.win.webContents.send('chirp:say', u); }

  /** Hands the keyboard to the bubble. Only in response to the user. */
  focus() {
    this.setFocusable(true);
    if (!this.win.isFocused()) this.win.focus();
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
    this.spot = Math.min(1, Math.max(0, (this.dragFrom + dx + this.birdX(this.win.getBounds().width) - bounds.x) / bounds.width));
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
    if (!mac) return this.win.setAlwaysOnTop(true, 'screen-saver');
    this.win.setAlwaysOnTop(true, 'floating', 1);
    this.glass?.setAlwaysOnTop(true, 'floating');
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
    if (next.x !== now.x || next.y !== now.y || next.width !== now.width || next.height !== now.height) {
      this.win.setBounds(next);
      if (this.frosted) this.frost(this.frosted);
    }
  }

  /** False when the Dock is hidden or on a side; the nest then stands on the bottom of the screen. */
  private onDock(): boolean {
    const d = screen.getPrimaryDisplay();
    return mac && d.workArea.y + d.workArea.height < d.bounds.y + d.bounds.height - 8;
  }

  private bounds() {
    const { workArea: a, bounds: b } = screen.getPrimaryDisplay();
    const { size, text } = this.nestView.look;
    const width = Math.min(Math.round(Math.max(WIDTH * text, 172 * size + 2 * MARGIN)), a.width);
    const waiting = this.state?.view === 'setup' && (!this.state.folder || !!this.state.change);
    const height = Math.min(Math.round((waiting ? DROP_HEIGHT : HEIGHT) * Math.max(1, text)), a.height) + (this.onDock() ? SINK : 0);
    const bottom = a.y + a.height + (this.onDock() ? SINK : 0);

    let x = a.x + a.width - width; // the corner by the clock
    if (this.spot !== null) x = b.x + this.spot * b.width - this.birdX(width);
    else if (this.onDock()) x = b.x + b.width / 2 + Math.max(60, this.dock / 2 - 130) - this.birdX(width);
    x = Math.round(Math.min(a.x + a.width - width, Math.max(a.x, x)));
    return { x, y: bottom - height, width, height };
  }
}
