import { app, Menu, nativeImage, Tray } from 'electron';
import { basename, join } from 'node:path';

export interface TrayView {
  folder: string | null;
  paused: boolean;
  problem: string | null;
}

export interface TrayActions {
  summon(): void;
  pickFolder(): void;
  editKey(): void;
  togglePause(): void;
}

export class ChirpTray {
  private readonly tray: Tray;
  private menu = Menu.buildFromTemplate([]);

  constructor(private readonly actions: TrayActions) {
    // Electron picks tray@1.25x, @1.5x, @2x or @3x to match the display scale.
    this.tray = new Tray(nativeImage.createFromPath(join(__dirname, 'renderer', 'assets', 'tray.png')));
    if (process.platform === 'darwin') {
      this.tray.on('click', () => this.tray.popUpContextMenu(this.menu));
    } else {
      this.tray.on('click', () => actions.summon());
    }
  }

  update({ folder, paused, problem }: TrayView) {
    const name = folder ? basename(folder) || folder : null;
    const status = !name ? 'No folder yet' : paused ? `Paused: ${name}` : `Watching: ${name}`;
    this.tray.setToolTip(`Chirp\n${status}`);
    const { actions } = this;
    this.menu = Menu.buildFromTemplate([
      { label: status.replaceAll('&', '&&'), enabled: false },
      ...(problem ? [{ label: problem.replaceAll('&', '&&'), enabled: false }] : []),
      { type: 'separator' },
      { label: 'Nudge me now', accelerator: 'CommandOrControl+Shift+Y', registerAccelerator: false, click: actions.summon },
      { label: paused ? 'Resume' : 'Pause', enabled: !!folder, click: actions.togglePause },
      { type: 'separator' },
      { label: 'Change folder…', click: actions.pickFolder },
      { label: 'Sarvam key…', click: actions.editKey },
      ...(app.isPackaged && process.platform !== 'linux' ? [{
        label: process.platform === 'win32' ? 'Start with Windows' : 'Start at login',
        type: 'checkbox' as const,
        checked: app.getLoginItemSettings().openAtLogin,
        click: (item: Electron.MenuItem) => app.setLoginItemSettings({ openAtLogin: item.checked }),
      }] : []),
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() },
    ]);
    if (process.platform !== 'darwin') this.tray.setContextMenu(this.menu);
  }
}
