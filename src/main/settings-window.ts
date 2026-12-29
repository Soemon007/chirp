import { app, BrowserWindow, ipcMain, screen } from 'electron';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { frosts, titleBar } from './title-bar';
import type { SettingsAction, SettingsView } from '../shared/settings-ipc';

const PLAIN = ['folder', 'tour', 'clips', 'video-studio', 'reset', 'reset-spot', 'get-key'] as const;

export function parseSettingsAction(raw: unknown): SettingsAction | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const a = raw as Record<string, unknown>;
  // The values themselves are checked by cleanPrefs.
  if (a.type === 'prefs') return typeof a.prefs === 'object' && a.prefs !== null ? { type: 'prefs', prefs: a.prefs } : null;
  if (a.type === 'key') return typeof a.key === 'string' && a.key.length <= 500 ? { type: 'key', key: a.key.trim() } : null;
  if (a.type === 'login') return { type: 'login', on: a.on === true };
  if (a.type === 'memory' && typeof a.folder === 'string' && typeof a.enabled === 'boolean') {
    return { type: 'memory', folder: a.folder, enabled: a.enabled };
  }
  if (a.type === 'memory-retry' && typeof a.folder === 'string') return { type: 'memory-retry', folder: a.folder };
  const plain = PLAIN.find((t) => t === a.type);
  return plain ? { type: plain } : null;
}

/** An ordinary window, so that the keyboard, zoom and screen readers work the way people are used to. */
export class SettingsWindow {
  private win: BrowserWindow | null = null;

  constructor(private readonly view: () => SettingsView, act: (a: SettingsAction) => void) {
    ipcMain.on('settings:action', (e, raw: unknown) => {
      if (!this.win || e.senderFrame !== this.win.webContents.mainFrame) return;
      const type = (raw as { type?: unknown } | null)?.type;
      if (type === 'ready') return this.refresh();
      if (type === 'filled') return this.front();
      const action = parseSettingsAction(raw);
      if (action) act(action);
    });
  }

  open() {
    if (!this.win) {
      const area = screen.getPrimaryDisplay().workArea;
      const width = Math.min(760, area.width);
      const height = Math.min(640, area.height);
      const win = (this.win = new BrowserWindow({
        width, height,
        // Beside the bubble where there is room, so that the penguin can be seen while its size changes.
        x: Math.max(area.x, Math.round(area.x + (area.width - 460 - width) / 2)), y: area.y + Math.round((area.height - height) / 2),
        minWidth: 460, minHeight: 420, show: false, title: 'Chirp settings',
        ...(process.platform === 'darwin'
          // The page leaves the sidebar clear, and the system frosts what is behind it.
          ? { titleBarStyle: 'hidden' as const, trafficLightPosition: { x: 19, y: 19 }, vibrancy: 'sidebar' as const, backgroundColor: '#00000000' }
          : { ...titleBar('#1f1f20', 44), ...(frosts() ? { backgroundMaterial: 'acrylic' as const, backgroundColor: '#00000000' } : { backgroundColor: '#262627' }) }),
        fullscreenable: false, icon: join(__dirname, 'renderer', 'assets', 'folder.png'),
        webPreferences: { preload: join(__dirname, 'settings-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false },
      }));
      win.setMenuBarVisibility(false);
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      win.webContents.on('will-navigate', (e) => e.preventDefault());
      win.on('closed', () => { this.win = null; });
      // It comes forward once the page says it has been filled in. A page that never does is shown anyway.
      const late = setTimeout(() => this.front(), 4000);
      win.once('show', () => clearTimeout(late));
      win.once('closed', () => clearTimeout(late));
      void win.loadURL(pathToFileURL(join(__dirname, 'settings', 'settings.html')).href);
    } else this.front();
  }

  refresh() {
    const view = this.view();
    if (this.win && process.platform === 'win32') this.win.setTitleBarOverlay({ color: view.prefs.contrast ? '#000000' : '#1f1f20' });
    this.win?.webContents.send('settings:view', view);
  }

  close() { this.win?.close(); }

  private front() {
    if (process.platform === 'darwin') app.focus({ steal: true }); // Chirp has no Dock icon to bring it forward.
    this.win?.show();
    this.win?.focus();
  }
}
