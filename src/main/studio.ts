import { BrowserWindow, desktopCapturer, ipcMain, powerMonitor, screen, session, systemPreferences } from 'electron';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Footage, StudioJob, StudioNews } from '../shared/studio';
import type { AudioPart, CaptureRegion, StoryRender } from '../video/types';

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
  private selected: { id: string; region: CaptureRegion } | null = null;
  private sourceGeneration = 0;
  private readonly jobs = new Map<number, { done(f: Footage | null): void; failed(e: Error): void; progress?(part: number): void }>();

  /** `changed` hears whether the screen is really being kept right now. */
  constructor(private readonly changed: (on: boolean) => void, private readonly mode: 'replay' | 'story' = 'replay') {
    ipcMain.on('studio:news', (e, news: StudioNews) => { if (this.win && e.senderFrame === this.win.webContents.mainFrame) this.hear(news); });
    // Nobody is building behind a locked screen.
    const leave = () => { this.away = true; if (this.mode === 'story') this.stopWindow(); else this.apply(); };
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

  async selectWindow(id: string, region: CaptureRegion) {
    if (this.mode !== 'story' || this.away) throw new Error('Screen capture is paused.');
    this.stopWindow();
    const selected = (this.selected = { id, region });
    const generation = this.sourceGeneration;
    try {
      await this.open();
      if (this.selected !== selected) throw new Error('The capture source changed.');
      this.send({ do: 'keep', seconds: 15 });
      await this.win!.webContents.executeJavaScript(`startReplay(${JSON.stringify(region)})`, true);
      if (generation !== this.sourceGeneration) throw new Error('The capture source changed.');
      this.live = true;
      this.changed(true);
    } catch (error) {
      if (this.selected === selected) this.stopWindow();
      throw error;
    }
  }

  stopWindow() {
    this.sourceGeneration++;
    this.selected = null;
    this.live = false;
    this.send({ do: 'stop' });
    this.changed(false);
  }

  async still(posterOnly = false) { return this.live ? this.job((id) => ({ do: 'still', id, posterOnly }), undefined, SAVE_MS) : null; }
  async record(seconds: number) { return this.live ? this.job((id) => ({ do: 'record', id, seconds }), undefined, SAVE_MS) : null; }

  async probe(bytes: Uint8Array, mime: string) {
    await this.open();
    return this.job((id) => ({ do: 'probe', id, bytes, mime }), undefined, 25_000);
  }

  async render(edit: StoryRender, progress: (part: number) => void, signal: AbortSignal) {
    await this.open();
    signal.throwIfAborted();
    return this.job((id) => ({ do: 'story', id, edit }), progress, 240_000, signal);
  }

  async assemble(parts: AudioPart[][], signal: AbortSignal) {
    await this.open();
    signal.throwIfAborted();
    return this.job((id) => ({ do: 'assemble', id, parts }), undefined, 25_000, signal);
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
    if (this.mode === 'story') { this.stopWindow(); return; }
    if (!this.running) return;
    console.warn('Chirp: the replay stopped.', why);
    this.running = this.live = false;
    this.changed(false);
    this.retry = setTimeout(() => this.apply(), RETRY_MS);
  }

  private open(): Promise<void> {
    if (this.win && this.loaded) return this.loaded;
    const own = session.fromPartition(this.mode === 'story' ? 'chirp-story-studio' : 'studio'); // not persisted
    own.setPermissionRequestHandler((_wc, permission, done) => done(permission === 'media' || permission === 'display-capture'));
    own.setDisplayMediaRequestHandler((request, done) => {
      if (this.mode === 'story') {
        const approved = this.selected;
        if (!approved || request.frame !== this.win?.webContents.mainFrame) { done({}); return; }
        void desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 0, height: 0 } }).then((sources) => {
          const source = sources.find((item) => item.id === approved.id);
          done(this.selected === approved && source ? { video: source } : {});
        }, () => done({}));
        return;
      }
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

  private job(make: (id: number) => StudioJob, progress?: (part: number) => void, limit?: number, signal?: AbortSignal): Promise<Footage | null> {
    const id = ++this.lastId;
    return new Promise((done, failed) => {
      const cleanup = () => { clearTimeout(timer); signal?.removeEventListener('abort', cancel); this.jobs.delete(id); };
      const cancel = () => { this.send({ do: 'cancel', id }); cleanup(); failed(new Error('The render was cancelled.')); };
      const timer = limit ? setTimeout(() => { this.send({ do: 'cancel', id }); cleanup(); failed(new Error('The studio took too long')); }, limit) : undefined;
      this.jobs.set(id, {
        done: (f) => { cleanup(); done(f); },
        failed: (e) => { cleanup(); failed(e); },
        ...(progress ? { progress } : {}),
      });
      if (signal?.aborted) cancel();
      else { signal?.addEventListener('abort', cancel, { once: true }); this.send(make(id)); }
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
