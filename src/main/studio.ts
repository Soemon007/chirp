import { BrowserWindow, desktopCapturer, ipcMain, powerMonitor, screen, session, systemPreferences } from 'electron';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Footage, StudioJob, StudioNews } from '../shared/studio';

const RETRY_MS = 4000;
const SAVE_MS = 15_000;

/** The hidden window that watches the screen and cuts the shorts. It only exists while there is something to do. */
export class Studio {
  private win: BrowserWindow | null = null;
  private loaded: Promise<void> | null = null;
  private wanted = false;
  private away = false;
  private seconds = 30;
  private running = false;
  /** Pictures are really coming in. */
  private live = false;
  private retry: NodeJS.Timeout | undefined;
  private lastId = 0;
  private readonly jobs = new Map<number, { done(f: Footage | null): void; failed(e: Error): void; progress?(part: number): void }>();

  /** `changed` hears whether the screen is really being kept right now. */
  constructor(private readonly changed: (on: boolean) => void) {
    ipcMain.on('studio:news', (e, news: StudioNews) => { if (this.win && e.senderFrame === this.win.webContents.mainFrame) this.hear(news); });
    // Nobody is building behind a locked screen.
    const leave = () => { this.away = true; this.apply(); };
    const back = () => { this.away = false; this.apply(); };
    powerMonitor.on('lock-screen', leave);
    powerMonitor.on('suspend', leave);
    powerMonitor.on('unlock-screen', back);
    powerMonitor.on('resume', back);
  }

  static allowed(): boolean {
    return process.platform !== 'darwin' || systemPreferences.getMediaAccessStatus('screen') === 'granted';
  }

  /** Makes macOS ask, and puts Chirp on the list in System Settings. */
  static async askPermission(): Promise<void> {
    await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } }).catch(() => []);
  }

  keep(on: boolean, seconds: number) {
    if (seconds !== this.seconds) this.send({ do: 'keep', seconds });
    this.seconds = seconds;
    this.wanted = on;
    this.apply();
  }

  get keeping() { return this.live; }

  hold() { if (this.live) this.send({ do: 'hold' }); }

  /** The last half minute as a video, or null when nothing was being kept. */
  async save(held = false): Promise<Footage | null> {
    if (!this.live) return null;
    return this.job((id) => ({ do: 'save', id, held }), undefined, SAVE_MS);
  }

  async film(job: Omit<Extract<StudioJob, { do: 'film' }>, 'do' | 'id'>, progress: (part: number) => void): Promise<Footage> {
    await this.open();
    const footage = await this.job((id) => ({ do: 'film', id, ...job }), progress);
    if (!footage) throw new Error('The short came out empty');
    return footage;
  }

  close() {
    clearTimeout(this.retry);
    this.wanted = this.running = this.live = false;
    this.win?.destroy();
  }

  private apply() {
    clearTimeout(this.retry);
    const on = this.wanted && !this.away && Studio.allowed();
    if (on === this.running) return;
    if (!on) {
      this.running = this.live = false;
      this.send({ do: 'stop' });
      this.changed(false);
      return;
    }
    this.running = true;
    void this.open()
      .then(() => this.send({ do: 'keep', seconds: this.seconds }))
      .then(() => this.win!.webContents.executeJavaScript('startReplay()', true))
      .then(() => { if (this.running) { this.live = true; this.changed(true); } else this.send({ do: 'stop' }); }, (e: Error) => this.lost(e.message));
  }

  private lost(why: string) {
    if (!this.running) return;
    console.warn('Chirp: the replay stopped.', why);
    this.running = this.live = false;
    this.changed(false);
    this.retry = setTimeout(() => this.apply(), RETRY_MS);
  }

  private open(): Promise<void> {
    if (this.win && this.loaded) return this.loaded;
    const own = session.fromPartition('studio'); // not persisted
    own.setPermissionRequestHandler((_wc, permission, done) => done(permission === 'media' || permission === 'display-capture'));
    own.setDisplayMediaRequestHandler((_request, done) => {
      const id = String(screen.getPrimaryDisplay().id);
      desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } }).then((sources) => {
        const source = sources.find((s) => s.display_id === id) ?? sources[0];
        done(source ? { video: source } : {});
      }, () => done({}));
    });
    const win = (this.win = new BrowserWindow({
      show: false, width: 200, height: 200, skipTaskbar: true, title: 'Chirp studio',
      webPreferences: { preload: join(__dirname, 'studio-preload.js'), session: own, contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false, backgroundThrottling: false },
    }));
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.webContents.on('render-process-gone', () => win.destroy());
    win.on('closed', () => {
      if (this.win !== win) return;
      this.win = null;
      this.loaded = null;
      for (const j of this.jobs.values()) j.failed(new Error('The studio window closed'));
      this.jobs.clear();
      this.lost('its window closed');
    });
    return (this.loaded = win.loadURL(pathToFileURL(join(__dirname, 'studio', 'studio.html')).href));
  }

  private send(job: StudioJob) { this.win?.webContents.send('studio:job', job); }

  private job(make: (id: number) => StudioJob, progress?: (part: number) => void, limit?: number): Promise<Footage | null> {
    const id = ++this.lastId;
    return new Promise((done, failed) => {
      const timer = limit ? setTimeout(() => { this.jobs.delete(id); failed(new Error('The studio took too long')); }, limit) : undefined;
      this.jobs.set(id, {
        done: (f) => { clearTimeout(timer); done(f); },
        failed: (e) => { clearTimeout(timer); failed(e); },
        ...(progress ? { progress } : {}),
      });
      this.send(make(id));
    });
  }

  private hear(news: StudioNews) {
    if (news.is === 'ended') return this.lost('the system ended it');
    const job = this.jobs.get(news.id);
    if (news.is === 'progress') return job?.progress?.(news.part);
    this.jobs.delete(news.id);
    if (news.is === 'done') job?.done(news.footage);
    else job?.failed(new Error(news.reason));
  }
}
