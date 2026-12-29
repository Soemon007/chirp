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
  toggleMute(): void;
  tour(): void;
  demo(): void;
  togglePause(): void;
  toggleReplay(): void;
  saveClip(): void;
  makeShort(): void;
  videoDesk(): void;
  stopVideoCapture(): void;
  openClips(): void;
  startOver(): void;
}

const telling = (prefs: Prefs, actions: TrayActions) => [
  { label: 'Tell Chirp something', accelerator: prefs.tellKeys, registerAccelerator: false, click: actions.summon },
  { label: 'Open the build diary', click: actions.openDiary },
  { label: 'Write a post now', click: actions.writePost },
];

const helping = (prefs: Prefs, actions: TrayActions) => [
  { label: 'Mute the penguin', type: 'checkbox' as const, checked: !prefs.voice, click: actions.toggleMute },
  { label: 'Settings…', accelerator: 'CommandOrControl+,', registerAccelerator: false, click: actions.openSettings },
  { label: 'Take the tour', click: actions.tour },
  { label: 'Try the demo project', click: actions.demo },
  { type: 'separator' as const },
  { label: 'Quit', click: () => app.quit() },
];

const filming = (prefs: Prefs, actions: TrayActions) => [
  { label: 'Instant replay', type: 'checkbox' as const, checked: prefs.replay, click: actions.toggleReplay },
  { label: `Save the last ${prefs.clipSeconds} seconds`, accelerator: prefs.clipKeys, registerAccelerator: false, enabled: prefs.replay, click: actions.saveClip },
  { label: 'Make a short from my clips', click: actions.makeShort },
  { label: 'Video studio…', click: actions.videoDesk },
  { label: 'Open the clips folder', click: actions.openClips },
  { type: 'separator' as const },
];

export class ChirpTray {
  private readonly tray: Tray;
  private menu = Menu.buildFromTemplate([]);
  private current: TrayView | null = null;
  private captured = { on: false, microphone: false };
  private readonly icon: Electron.NativeImage;

  constructor(private readonly actions: TrayActions) {
    // Electron picks tray@1.25x, @1.5x, @2x or @3x to match the display scale.
    this.icon = nativeImage.createFromPath(join(__dirname, 'renderer', 'assets', 'tray.png'));
    this.tray = new Tray(this.icon);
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
      ...helping(prefs, actions),
    ]);
    if (process.platform !== 'darwin') this.tray.setContextMenu(this.menu);
  }

  update({ folder, paused, problem, prefs }: TrayView) {
    this.current = { folder, paused, problem, prefs };
    const name = folder ? basename(folder) || folder : null;
    const status = !name ? 'No folder yet' : paused ? `Paused: ${name}` : `Watching: ${name}`;
    const capture = this.captured.microphone ? 'Screen capture · microphone listening' : this.captured.on ? 'Approved window capture' : '';
    this.tray.setToolTip(['Chirp', status, capture].filter(Boolean).join('\n'));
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
      ...(this.captured.on ? [{ label: 'Stop approved-window capture', click: actions.stopVideoCapture }] : []),
      { label: 'Change folder…', click: actions.pickFolder },
      ...helping(prefs, actions),
    ]);
    if (process.platform !== 'darwin') this.tray.setContextMenu(this.menu);
  }

  capture(on: boolean, microphone: boolean) {
    if (this.captured.on === on && this.captured.microphone === microphone) return;
    this.captured = { on, microphone };
    if (on && !this.icon.isEmpty()) {
      const { width, height } = this.icon.getSize();
      const data = this.icon.toBitmap();
      const size = Math.max(3, Math.round(width / 3));
      for (let y = 0; y < size; y++) for (let x = width - size; x < width; x++) {
        const offset = (y * width + x) * 4;
        data.set(microphone ? [102, 100, 255, 255] : [71, 181, 255, 255], offset);
      }
      this.tray.setImage(nativeImage.createFromBitmap(data, { width, height }));
    } else this.tray.setImage(this.icon);
    if (this.current) this.update(this.current);
  }
}
