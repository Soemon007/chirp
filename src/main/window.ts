import { BrowserWindow, screen } from 'electron';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { UiState } from '../shared/ipc';

const WIDTH = 440;
const HEIGHT = 720;
/** Long enough for the bird to duck back down before the window goes away. */
const EXIT_MS = 420;
/** Views with something to type in, or that the user has already clicked into. */
const FOCUSABLE = new Set<UiState['view']>(['setup', 'drafting', 'draft']);

/** The transparent strip in the bottom-right corner that the bird lives in. */
export class PerchWindow {
  readonly win: BrowserWindow;
  private hideTimer: NodeJS.Timeout | undefined;
  private state: UiState = { view: 'hidden' };

  constructor() {
    this.win = new BrowserWindow({
      ...this.bounds(),
      show: false, frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false, thickFrame: false,
      resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
      skipTaskbar: true, focusable: false, alwaysOnTop: true, acceptFirstMouse: true, title: 'Chirp',
      // Tool windows stay out of Alt-Tab; panels do the same job on macOS.
      ...(process.platform === 'win32' ? { type: 'toolbar' } : process.platform === 'darwin' ? { type: 'panel' } : {}),
      webPreferences: {
        preload: join(__dirname, 'preload.js'),
        contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false,
        autoplayPolicy: 'no-user-gesture-required', backgroundThrottling: false, spellcheck: true,
      },
    });
    const { win } = this;
    win.setAlwaysOnTop(true, 'screen-saver');
    if (process.platform === 'darwin') win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    this.setInteractive(false);

    const wc = win.webContents;
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('will-navigate', (e) => e.preventDefault());
    wc.on('will-attach-webview', (e) => e.preventDefault());
    wc.session.setPermissionRequestHandler((_wc, _permission, done) => done(false));
    wc.on('render-process-gone', () => win.reload());

    const place = () => win.setBounds(this.bounds());
    screen.on('display-metrics-changed', place);
    screen.on('display-added', place);
    screen.on('display-removed', place);
    void win.loadURL(pathToFileURL(join(__dirname, 'renderer', 'index.html')).href);
  }

  /** Clicks outside the bubble and bird go to whatever is underneath. */
  setInteractive(on: boolean) {
    if (on) this.win.setIgnoreMouseEvents(false);
    else this.win.setIgnoreMouseEvents(true, { forward: true });
  }

  push(state: UiState) {
    this.state = state;
    clearTimeout(this.hideTimer);
    const { win } = this;
    if (state.view === 'hidden') {
      this.setInteractive(false);
      this.setFocusable(false);
      this.hideTimer = setTimeout(() => win.hide(), EXIT_MS);
    } else {
      if (!win.isVisible()) {
        win.setBounds(this.bounds());
        win.showInactive(); // Never takes focus from the editor.
        win.setAlwaysOnTop(true, 'screen-saver');
      }
      if (FOCUSABLE.has(state.view)) this.focus();
      else if (state.view === 'nudge') this.setFocusable(false);
    }
    this.sync();
  }

  /** Sends the current state again, e.g. once the page has loaded. */
  sync() {
    this.win.webContents.send('chirp:state', this.state);
  }

  /** Hands the keyboard to the bubble. Only in response to the user. */
  focus() {
    this.setFocusable(true);
    if (!this.win.isFocused()) this.win.focus();
  }

  private setFocusable(on: boolean) {
    if (this.win.isFocusable() === on) return;
    this.win.setFocusable(on);
    // Windows ties the taskbar button to focusability.
    this.win.setSkipTaskbar(true);
  }

  private bounds() {
    const display = screen.getPrimaryDisplay();
    const a = { ...display.workArea };
    // The Dock doesn't reach the corner the way the taskbar does, so on a Mac the bird rises from the screen edge beside it.
    if (process.platform === 'darwin') a.height = display.bounds.y + display.bounds.height - a.y;
    const width = Math.min(WIDTH, a.width);
    const height = Math.min(HEIGHT, a.height);
    return { x: a.x + a.width - width, y: a.y + a.height - height, width, height };
  }
}
