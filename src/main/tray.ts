import { app, Menu, nativeImage, Tray } from 'electron';
import { basename, join } from 'node:path';
import type { Language } from '../shared/types';

export interface TrayView {
  folder: string | null;
  paused: boolean;
  problem: string | null;
  language: Language;
  screenshots: boolean;
  nap: boolean;
  replay: boolean;
}

export interface TrayActions {
  summon(): void;
  nudge(): void;
  writePost(): void;
  openDiary(): void;
  pickFolder(): void;
  editKey(): void;
  togglePause(): void;
  setLanguage(language: Language): void;
  toggleScreenshots(): void;
  toggleNap(): void;
  toggleReplay(): void;
  saveClip(): void;
  makeShort(): void;
  openClips(): void;
  startOver(): void;
}

const languages = (language: Language, actions: TrayActions) =>
  ([['hinglish', 'Hinglish'], ['english', 'English']] as const).map(([id, label]) =>
    ({ label, type: 'radio' as const, checked: language === id, click: () => actions.setLanguage(id) }));

const napping = (nap: boolean, actions: TrayActions) =>
  ({ label: process.platform === 'darwin' ? 'Nap on the Dock' : 'Nap on the taskbar', type: 'checkbox' as const, checked: nap, click: actions.toggleNap });

const telling = (actions: TrayActions) => [
  { label: 'Tell Chirp something', accelerator: 'CommandOrControl+Shift+Y', registerAccelerator: false, click: actions.summon },
  { label: 'Open the build diary', click: actions.openDiary },
  { label: 'Write a post now', click: actions.writePost },
];

const filming = (replay: boolean, actions: TrayActions) => [
  { label: 'Instant replay (last 30 seconds)', type: 'checkbox' as const, checked: replay, click: actions.toggleReplay },
  { label: 'Save the last 30 seconds', accelerator: 'CommandOrControl+Alt+R', registerAccelerator: false, enabled: replay, click: actions.saveClip },
  { label: 'Make a short from my clips', click: actions.makeShort },
  { label: 'Open the clips folder', click: actions.openClips },
  { type: 'separator' as const },
];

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

  /** The preview has no project or key, so its menu only drives the character. */
  preview(language: Language, nap: boolean, replay: boolean) {
    const { actions } = this;
    this.tray.setToolTip('Chirp preview');
    this.menu = Menu.buildFromTemplate([
      { label: 'Chirp preview, sample text only', enabled: false },
      { type: 'separator' },
      ...telling(actions),
      { label: 'Skip to the next scene', click: actions.nudge },
      { label: 'Start over', click: actions.startOver },
      { type: 'separator' },
      ...filming(replay, actions),
      { label: 'Language', submenu: languages(language, actions) },
      napping(nap, actions),
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() },
    ]);
    if (process.platform !== 'darwin') this.tray.setContextMenu(this.menu);
  }

  update({ folder, paused, problem, language, screenshots, nap, replay }: TrayView) {
    const name = folder ? basename(folder) || folder : null;
    const status = !name ? 'No folder yet' : paused ? `Paused: ${name}` : `Watching: ${name}`;
    this.tray.setToolTip(`Chirp\n${status}`);
    const { actions } = this;
    this.menu = Menu.buildFromTemplate([
      { label: status.replaceAll('&', '&&'), enabled: false },
      ...(problem ? [{ label: problem.replaceAll('&', '&&'), enabled: false }] : []),
      { type: 'separator' },
      ...telling(actions),
      { label: 'Nudge me now', click: actions.nudge },
      { label: paused ? 'Resume' : 'Pause', enabled: !!folder, click: actions.togglePause },
      { type: 'separator' },
      ...filming(replay, actions),
      { label: 'Language', submenu: languages(language, actions) },
      napping(nap, actions),
      { label: 'Take a screenshot for the post', type: 'checkbox', checked: screenshots, click: actions.toggleScreenshots },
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
