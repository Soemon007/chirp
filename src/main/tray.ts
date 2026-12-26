import { app, Menu, nativeImage, Tray } from 'electron';
import { basename, join } from 'node:path';
import type { Prefs } from '../shared/prefs';

export interface TrayView {
  folder: string | null;
  paused: boolean;
  problem: string | null;
  prefs: Prefs;
}

export interface TrayActions {
  summon(): void;
  nudge(): void;
  writePost(): void;
  openDiary(): void;
  pickFolder(): void;
  openSettings(): void;
  tour(): void;
  togglePause(): void;
  toggleReplay(): void;
  saveClip(): void;
  makeShort(): void;
  openClips(): void;
  startOver(): void;
}

const telling = (prefs: Prefs, actions: TrayActions) => [
  { label: 'Tell Chirp something', accelerator: prefs.tellKeys, registerAccelerator: false, click: actions.summon },
  { label: 'Open the build diary', click: actions.openDiary },
  { label: 'Write a post now', click: actions.writePost },
];

const helping = (actions: TrayActions) => [
  { label: 'Settings…', accelerator: 'CommandOrControl+,', registerAccelerator: false, click: actions.openSettings },
  { label: 'Take the tour', click: actions.tour },
  { type: 'separator' as const },
  { label: 'Quit', click: () => app.quit() },
];

const filming = (prefs: Prefs, actions: TrayActions) => [
  { label: 'Instant replay', type: 'checkbox' as const, checked: prefs.replay, click: actions.toggleReplay },
  { label: `Save the last ${prefs.clipSeconds} seconds`, accelerator: prefs.clipKeys, registerAccelerator: false, enabled: prefs.replay, click: actions.saveClip },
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
  preview(prefs: Prefs) {
    const { actions } = this;
    this.tray.setToolTip('Chirp preview');
    this.menu = Menu.buildFromTemplate([
      { label: 'Chirp preview, sample text only', enabled: false },
      { type: 'separator' },
      ...telling(prefs, actions),
      { label: 'Skip to the next scene', click: actions.nudge },
      { label: 'Start over', click: actions.startOver },
      { type: 'separator' },
      ...filming(prefs, actions),
      ...helping(actions),
    ]);
    if (process.platform !== 'darwin') this.tray.setContextMenu(this.menu);
  }

  update({ folder, paused, problem, prefs }: TrayView) {
    const name = folder ? basename(folder) || folder : null;
    const status = !name ? 'No folder yet' : paused ? `Paused: ${name}` : `Watching: ${name}`;
    this.tray.setToolTip(`Chirp\n${status}`);
    const { actions } = this;
    this.menu = Menu.buildFromTemplate([
      { label: status.replaceAll('&', '&&'), enabled: false },
      ...(problem ? [{ label: problem.replaceAll('&', '&&'), enabled: false }] : []),
      { type: 'separator' },
      ...telling(prefs, actions),
      { label: 'Nudge me now', click: actions.nudge },
      { label: paused ? 'Resume' : 'Pause', enabled: !!folder, click: actions.togglePause },
      { type: 'separator' },
      ...filming(prefs, actions),
      { label: 'Change folder…', click: actions.pickFolder },
      ...helping(actions),
    ]);
    if (process.platform !== 'darwin') this.tray.setContextMenu(this.menu);
  }
}
