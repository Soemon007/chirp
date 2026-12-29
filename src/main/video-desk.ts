import { app, BrowserWindow, desktopCapturer, dialog, ipcMain, nativeImage, powerMonitor, screen } from 'electron';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { Readable } from 'node:stream';
import { redactSecrets } from '../core/redact';
import type { SarvamClient } from '../core/sarvam';
import type { MemoryStore } from '../memory/store';
import type { Footage } from '../shared/studio';
import type { CaptureWindow, DeskAction, DeskState } from '../video/desk-ipc';
import { checkPlan, direct, eligibleShot } from '../video/director';
import { writeNarration } from '../video/narration';
import { alignmentClips } from '../video/pacing';
import { beatShots, focusRegions, makeShot, openingForPlan, refreshHook, setBeatShots, shotAssetIds, shotProblem, visualCues } from '../video/storyboard';
import { metricsFor, type TimelineDiagnostics } from '../video/timeline';
import { defaultStoryStyle, shotRoles, spokenLine, videoFormats } from '../video/types';
import { assetId, MAX_ASSET_BYTES, VideoLibrary } from '../video/library';
import { samplePanel, shotNote, tidepoolPanels } from '../video/sample';
import { validRegion, type AudioPart, type MediaAsset, type Preset, type RenderShot, type RenderVisual, type SpokenWord, type StoryAudio, type VideoPlan, type VideoSource } from '../video/types';
import { piece } from './reel';
import { titleBar } from './title-bar';
import { Studio } from './studio';
import { captureSound, sampleNarration, VideoVoice } from './video-voice';

interface VideoProject {
  id: string;
  store: MemoryStore;
  sample: boolean;
  client: SarvamClient | null;
  preparedFixture?: boolean;
  requireLiveDirector?: boolean;
  sampleSource?: (preset: Preset) => Promise<() => VideoSource>;
}

const mediaTypes: Record<string, string> = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime' };
const link = (id: string, kind: 'media' | 'poster' | 'preview') => `chirp-video://${kind}/${id}`;
const errorText = (e: unknown) => e instanceof Error ? redactSecrets(e.message).slice(0, 220) : 'The video operation failed.';
const hash = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex');

export class VideoDesk {
  private win: BrowserWindow | null = null;
  private readonly studio: Studio;
  private readonly voice: VideoVoice;
  private viewProject = '';
  private library: VideoLibrary | null = null;
  private story: (() => VideoSource) | null = null;
  private plan: VideoPlan | null = null;
  private preset: Preset = 'full_project';
  private format: DeskState['format'] = 'portrait_9_16';
  private narration: DeskState['narration'] = 'captions';
  private visualEnabled = false;
  private alignEnabled = false;
  private style = { ...defaultStoryStyle };
  private windows: CaptureWindow[] = [];
  private source: CaptureWindow | null = null;
  private session = 0;
  private captureBusy = false;
  private busy: AbortController | null = null;
  private status = '';
  private progress: number | null = null;
  private preview: { id: string; bytes: Uint8Array; fingerprint: string; syncedReveals: number;
    diagnostics?: TimelineDiagnostics; assetWarnings: string[] } | null = null;
  private readonly recorded = new Map<string, Uint8Array>();
  private readonly spoken = new Map<string, Uint8Array>();
  private readonly aligned = new Map<string, SpokenWord[] | undefined>();
  private stableTimer: NodeJS.Timeout | null = null;
  private sampling = false;
  private retitled = false;
  private previousFrame: Buffer | null = null;
  private savedFrame: Buffer | null = null;
  private readonly automatic: number[] = [];
  private captureFolder: string | null = null;
  private captureProvenance: MediaAsset['capture'];
  private companionAudible = false;

  constructor(private readonly data: string, private readonly current: () => VideoProject | null,
    private readonly captureChanged: (on: boolean, microphone: boolean) => void) {
    this.studio = new Studio((on) => { if (!on && this.source) this.endCapture('Capture paused. Confirm the window again to resume.'); }, 'story');
    this.voice = new VideoVoice((intent) => void this.command(intent),
      (why) => { if (this.source) { captureSound('stopped'); this.message('Voice Capture stopped. ' + why); } },
      (words) => { if (!this.captureBusy) this.message(words ? `Heard: “${words}”` : 'The microphone is on, but no sound comes in. Check System Settings, Sound, Input.'); });
    ipcMain.handle('video:action', (event, raw: unknown) => {
      if (!this.win || event.senderFrame !== this.win.webContents.mainFrame) return null;
      return this.handle(raw);
    });
    const displayChanged = () => { if (this.source) this.endCapture('Display changed. Confirm the window and crop again.'); };
    // The work area also changes when the Dock or menu bar hides, which leaves the window as it was.
    const metricsChanged = (_event: unknown, _display: unknown, changed: string[]) => { if (changed.some((what) => what !== 'workArea')) displayChanged(); };
    screen.on('display-added', displayChanged);
    screen.on('display-removed', displayChanged);
    screen.on('display-metrics-changed', metricsChanged);
    powerMonitor.on('lock-screen', () => { if (this.source) this.endCapture('Capture paused when the computer locked.'); });
  }

  async open(story?: () => VideoSource) {
    this.sync();
    const project = this.current();
    if (story) {
      const next = story();
      if (!project || next.projectId !== project.id) throw new Error('Switch back to this draft’s project.');
      let previous = '';
      try { previous = this.story?.().draftId ?? ''; } catch { /* Replace a stale draft with the new selection. */ }
      if (previous !== next.draftId) this.selectStory(story);
    }
    if (this.win) { this.front(this.win); this.push(); return; }
    const win = this.win = new BrowserWindow({ width: 1140, height: 850, minWidth: 720, minHeight: 600, show: false,
      title: 'Chirp Video', icon: join(__dirname, 'renderer', 'assets', 'folder.png'),
      ...(process.platform === 'darwin' ? { titleBarStyle: 'hidden' as const, trafficLightPosition: { x: 19, y: 19 } } : titleBar('#232324', 51)), backgroundColor: '#1f1f20',
      webPreferences: { preload: join(__dirname, 'video-preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false } });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (event) => event.preventDefault());
    win.on('closed', () => {
      if (this.win !== win) return;
      this.win = null;
      this.endCapture();
      this.busy?.abort();
      this.preview = null;
      this.recorded.clear();
    });
    await win.loadFile(join(__dirname, 'video', 'desk.html'));
    if (this.win === win) { this.front(win); this.push(); }
  }

  private front(win: BrowserWindow) {
    if (process.platform === 'darwin') app.focus({ steal: true }); // Chirp has no Dock icon to bring it forward.
    win.show();
    win.focus();
  }

  private selectStory(story: () => VideoSource) {
    const next = story();
    this.busy?.abort();
    this.story = story;
    this.preset = next.category === 'build_update' ? 'build_update' : 'full_project';
    this.plan = this.current()?.store.storyboard(next.projectId, next.draftId, this.preset) ?? null;
    this.recorded.clear();
    this.preview = null;
    this.status = '';
  }

  sync() {
    const project = this.current();
    const id = project?.id ?? '';
    if (this.viewProject === id) return;
    this.endCapture();
    this.busy?.abort();
    this.viewProject = id;
    this.story = null;
    this.plan = null;
    this.preview = null;
    this.windows = [];
    this.recorded.clear();
    this.spoken.clear();
    this.aligned.clear();
    this.narration = 'captions';
    this.visualEnabled = false;
    this.alignEnabled = false;
    this.library = project ? new VideoLibrary(project.store, id, this.data) : null;
    if (project) project.store.recoverVideoRenders(project.id);
    void this.library?.reconcile().then(() => this.push(), () => {});
    this.push();
  }

  pause() { if (this.source) this.endCapture('Capture paused.'); }
  setCompanionAudible(audible: boolean) { this.companionAudible = audible; }
  pinIfCapturing(): boolean {
    if (!this.source) return false;
    void this.capture('pin').catch((error) => this.message(errorText(error)));
    return true;
  }
  close() { this.endCapture(); this.busy?.abort(); this.studio.close(); }

  private message(status: string) { this.status = status; this.push(); }
  private push() {
    this.captureChanged(!!this.source, this.voice.listening);
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send('video:state', this.state());
  }

  private state(): DeskState {
    const project = this.current();
    let story = '', events: DeskState['events'] = [], media: DeskState['media'] = [];
    try {
      story = this.story?.().title ?? '';
      events = project?.store.postEvents(project.id, { limit: 24 }).map((event) => ({ id: event.id, label: event.title })) ?? [];
      media = this.library?.list().filter((item) => !item.expiresAt || Date.parse(item.expiresAt) > Date.now()).map((item) => ({
        ...item, ...project?.store.videoLinks(project.id, item.id)[0], poster: link(item.id, 'poster'), url: link(item.id, 'media'),
      })) ?? [];
    } catch { /* A stale draft is handled by the action that needs that revision. */ }
    return { empty: !project, sample: !!project?.sample, story, preset: this.preset, format: this.format, narration: this.narration,
      cloud: !!project?.client, visualEnabled: this.visualEnabled, alignEnabled: this.alignEnabled,
      style: this.plan?.style ?? this.style, diagnostics: this.preview?.diagnostics,
      handsFree: VideoVoice.available, listening: this.voice.listening, source: this.source?.name ?? null,
      windows: this.windows, events, media, plan: this.plan, preview: this.preview ? link(this.preview.id, 'preview') : null,
      progress: this.progress, busy: !!this.busy, status: this.status, recorded: [...this.recorded.keys()],
      syncedReveals: this.preview?.syncedReveals ?? 0 };
  }

  private async handle(raw: unknown): Promise<DeskState> {
    this.sync();
    if (!raw || typeof raw !== 'object' || !('type' in raw)) return this.state();
    const action = raw as DeskAction;
    try {
      if (action.type === 'cancel') this.busy?.abort();
      else if (action.type === 'stop') this.endCapture('Capture stopped.');
      else if (action.type === 'state') return this.state();
      else if (this.busy && action.type !== 'voice') throw new Error('Wait for the current video operation, or cancel it.');
      else await this.act(action);
    } catch (error) { this.message(errorText(error)); }
    this.push();
    return this.state();
  }

  private async act(action: DeskAction) {
    const library = this.library, project = this.current();
    if (!project || !library) throw new Error('Choose a project folder first.');
    switch (action.type) {
      case 'windows': {
        if (project.sample) throw new Error('Sample mode uses local Tidepool fixtures.');
        if (!Studio.allowed()) {
          await Studio.askPermission();
          if (!Studio.allowed()) throw new Error('macOS is not letting Chirp see other windows yet. Allow it under System Settings, Privacy & Security, Screen & System Audio Recording, then quit and reopen Chirp.');
        }
        const own = new Set(BrowserWindow.getAllWindows().map((window) => window.getMediaSourceId()));
        const items = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 480, height: 300 } });
        if (this.current()?.id !== project.id) return;
        this.windows = items.filter((item) => !own.has(item.id) && !item.thumbnail.isEmpty()).slice(0, 24)
          .map((item) => ({ id: item.id, name: item.name, preview: item.thumbnail.toDataURL() }));
        this.status = this.windows.length ? 'Choose a window and confirm its crop.' : 'Open a project window, then look for it again.';
        return;
      }
      case 'start': {
        const source = this.windows.find((item) => item.id === action.id);
        if (!source || !action.region || !validRegion(action.region.crop) ||
          (action.region.mask !== null && !validRegion(action.region.mask))) throw new Error('Choose a listed window and a valid crop and mask.');
        this.endCapture();
        const session = this.session;
        const region = { crop: action.region.crop, mask: action.region.mask };
        await this.studio.selectWindow(source.id, region);
        if (session !== this.session || this.current()?.id !== project.id) {
          this.studio.stopWindow();
          return;
        }
        this.source = source;
        this.captureFolder = project.id;
        this.captureProvenance = { session: randomUUID(), startedAt: new Date().toISOString(), source: redactSecrets(source.name), region };
        this.stableTimer = setInterval(() => { void this.sampleStableFrame(); }, 750);
        this.status = 'Capturing the approved window.';
        return;
      }
      case 'voice':
        if (action.enabled !== true) { this.voice.stop(); this.status = 'Voice Capture off.'; return; }
        if (!this.source) throw new Error('Confirm a capture window first.');
        this.message('Starting Voice Capture. Your computer may ask for permission first.');
        await this.voice.start();
        this.status = 'Listening for “Hey Chirp” capture commands.';
        return;
      case 'still': case 'clip': case 'pin': await this.capture(action.type); return;
      case 'import': await this.importMedia(project, library); return;
      case 'approve': {
        const item = library.find(action.id);
        library.saveManifest({ ...item, review: 'approved', expiresAt: null });
        this.invalidatePreview();
        this.status = 'Approved for the local storyboard.';
        return;
      }
      case 'remove':
        library.find(action.id);
        this.invalidatePreview();
        await library.delete(action.id);
        this.status = 'Removed from the project library.';
        return;
      case 'attach':
        library.find(action.id);
        if (!['proof', 'illustration', 'later_demo'].includes(action.relation) ||
          typeof action.eventId !== 'string' || !project.store.postEvents(project.id, { eventIds: [action.eventId], limit: 1 }).length) {
          throw new Error('Choose an event from this project.');
        }
        project.store.linkVideoAsset(project.id, action.id, action.eventId, action.relation);
        this.invalidatePreview();
        this.status = 'Media linked to the event.';
        return;
      case 'visual':
        this.visualEnabled = action.enabled === true && !!project.client;
        if (!this.visualEnabled) this.busy?.abort();
        return;
      case 'align':
        this.alignEnabled = action.enabled === true && !!project.client;
        this.aligned.clear();
        this.invalidatePreview();
        return;
      case 'analyze': await this.analyze(project, library, action.id); return;
      case 'sample': case 'preset': {
        if (action.preset !== 'full_project' && action.preset !== 'build_update') return;
        if (project.sampleSource) {
          await this.run(async (signal) => {
            const source = await project.sampleSource!(action.preset);
            signal.throwIfAborted();
            this.story = source;
            await this.seed(project, library, signal);
          });
        }
        this.preset = action.preset;
        const source = this.story?.();
        this.plan = source ? project.store.storyboard(project.id, source.draftId, this.preset) : null;
        this.recorded.clear();
        this.invalidatePreview();
        return;
      }
      case 'narration':
        if (['captions', 'stock', 'recorded'].includes(action.mode)) { this.narration = action.mode; this.invalidatePreview(); }
        return;
      case 'format':
        if (typeof action.format === 'string' && Object.hasOwn(videoFormats, action.format) && this.format !== action.format) {
          this.format = action.format;
          this.invalidatePreview();
        }
        return;
      case 'style': {
        const settings = action.style;
        if (!settings || typeof settings.effects !== 'boolean' || typeof settings.flash !== 'boolean' ||
          typeof settings.reducedMotion !== 'boolean' || !Number.isFinite(settings.clickVolume)) return;
        this.style = { effects: settings.effects, flash: settings.flash, reducedMotion: settings.reducedMotion,
          clickVolume: Math.max(0, Math.min(0.25, settings.clickVolume)) };
        if (this.plan) this.save(project, { ...this.plan, style: this.style });
        else this.invalidatePreview();
        return;
      }
      case 'visual-role': case 'focus': {
        const asset = library.find(action.id);
        if (asset.review !== 'approved') throw new Error('Approve the asset before changing its visual metadata.');
        if (action.type === 'visual-role') {
          if (action.role !== null && !shotRoles.includes(action.role)) return;
          if (action.role === 'atmosphere' && project.store.videoLinks(project.id, asset.id)[0]?.relation === 'proof') {
            throw new Error('Change the evidence link to illustration before using this media as atmosphere.');
          }
          library.saveManifest({ ...asset, roles: action.role ? [action.role] : undefined });
        } else {
          if (action.rect !== null && !validRegion(action.rect)) throw new Error('The focus area must be inside the frame.');
          library.saveManifest({ ...asset, focusRegions: action.rect ? [{ id: 'manual', type: 'subject', confidence: 1, rect: action.rect }] : undefined });
        }
        this.invalidatePreview();
        return;
      }
      case 'generate': await this.makePlan(project, library); return;
      case 'shot': case 'shot-composition': case 'trim': case 'move': case 'lock': case 'drop': await this.edit(project, action); return;
      case 'recorded': await this.recording(action.beatId); return;
      case 'preview': await this.render(project, library, false); return;
      case 'export': await this.render(project, library, true); return;
    }
  }

  private requireStory() {
    if (!this.story) throw new Error('Open Make video from a verified post, or choose a sample preset.');
    return this.story();
  }

  private invalidatePreview() { this.preview = null; }

  private endCapture(status = '') {
    this.session++;
    this.source = null;
    this.captureFolder = null;
    this.captureProvenance = undefined;
    this.voice?.stop();
    if (this.stableTimer) clearInterval(this.stableTimer);
    this.stableTimer = null;
    this.previousFrame = this.savedFrame = null;
    this.retitled = false;
    if (this.studio?.keeping) this.studio.stopWindow();
    if (status) this.message(status);
  }

  /** A spoken command. The person is usually in another window, so sounds say what happened. */
  private async command(intent: 'still' | 'clip') {
    const usable = () => !!this.source && this.voice.listening;
    if (!usable() || this.companionAudible || this.win?.webContents.isCurrentlyAudible()) return;
    // One of Chirp's own previews may be on its way. It only takes a moment.
    for (let i = 0; this.captureBusy && i < 20; i++) await new Promise((done) => setTimeout(done, 150));
    if (!usable()) return;
    if (this.captureBusy) return this.message('Heard you, but Chirp is still recording. Say it again in a moment.');
    if (intent === 'clip') captureSound('heard');
    try {
      if (await this.capture(intent)) captureSound('saved');
    } catch (error) {
      captureSound('stopped');
      this.message(errorText(error));
    }
  }

  private async capture(kind: 'still' | 'clip' | 'pin', label?: string) {
    const source = this.source, library = this.library, session = this.session;
    if (!source || !library) throw new Error('Confirm a capture window first.');
    if (this.captureBusy) return null;
    const current = () => this.session === session && this.current()?.id === this.captureFolder;
    const capture = this.captureProvenance;
    this.captureBusy = true;
    try {
      if (kind === 'clip') this.message('Recording an eight-second screen clip…');
      const footage = await (kind === 'still' ? this.studio.still() : kind === 'clip' ? this.studio.record(8) : this.studio.save());
      if (!footage || !current()) throw new Error('The approved stream ended or has not delivered its first frame.');
      const mime = kind === 'still' ? 'image/jpeg' : 'video/mp4';
      const probe = await this.studio.probe(footage.bytes, mime);
      if (!probe) throw new Error('The capture could not be decoded.');
      const item = await library.save(footage.bytes, probe, { kind: kind === 'still' ? 'still' : 'clip', mime,
        origin: 'capture', capture, label: label ?? (kind === 'still' ? 'Screen still' : 'Screen clip') }, current);
      // The same picture is kept once. When the person asks for it, it becomes theirs instead of Chirp's own preview.
      const asked = kind !== 'pin' && !label;
      if (asked && item.label === 'Stable preview') library.saveManifest({ ...item, label: 'Screen still', recordedAt: new Date().toISOString() });
      this.message(kind === 'still' ? 'Screenshot saved for review.' : 'Clip saved for review.');
      return item;
    } finally { this.captureBusy = false; }
  }

  private async sampleStableFrame() {
    if (!this.source || this.sampling) return;
    this.sampling = true;
    const minute = Date.now();
    while (this.automatic[0] !== undefined && minute - this.automatic[0] >= 3_600_000) this.automatic.shift();
    const session = this.session;
    try {
      const source = this.source;
      const windows = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 0, height: 0 } });
      if (session !== this.session) return;
      const now = windows.find((item) => item.id === source.id);
      if (!now) { this.endCapture('The approved window closed. Choose a window to resume.'); return; }
      // An editor's title follows the open file. Asked-for captures go on, but Chirp saves nothing by itself under another title.
      this.retitled = now.name !== source.name;
      if (this.retitled) return;
      if (this.captureBusy || this.busy) return;
      const still = await this.studio.still(true);
      if (!still || session !== this.session) return;
      const rgb = nativeImage.createFromDataURL(still.poster).resize({ width: 32, height: 20 }).toBitmap();
      const distance = (previous: Buffer | null) => {
        if (!previous || previous.length !== rgb.length) return 255;
        let sum = 0;
        for (let i = 0; i < rgb.length; i += 4) sum += Math.abs(rgb[i]! - previous[i]!) + Math.abs(rgb[i + 1]! - previous[i + 1]!) + Math.abs(rgb[i + 2]! - previous[i + 2]!);
        return sum / (rgb.length * 0.75);
      };
      const stable = distance(this.previousFrame) < 1;
      this.previousFrame = rgb;
      if (!stable || distance(this.savedFrame) < 8 || this.automatic.length >= 12 ||
        minute - (this.automatic.at(-1) ?? 0) < 20_000) return;
      this.savedFrame = rgb;
      this.automatic.push(minute);
      await this.capture('still', 'Stable preview');
    } catch { /* The approved capture may have ended while taking the still. */ }
    finally { this.sampling = false; }
  }

  markCommit(head: () => Promise<string | null>) {
    const project = this.current();
    const id = project?.id, session = this.session;
    if (!this.source || this.retitled || !project || this.captureBusy || !this.savedFrame) return;
    if (Date.now() - (this.automatic.at(-1) ?? 0) < 20_000 || this.automatic.length >= 12) return;
    this.automatic.push(Date.now());
    void Promise.all([this.capture('pin', 'Local commit checkpoint'), head()]).then(([asset, commit]) => {
      if (asset && commit && id === this.current()?.id && session === this.session && this.library) {
        this.library.saveManifest({ ...asset, commit });
        this.linkCheckpoints();
      }
    }).catch(() => {});
  }

  linkCheckpoints() {
    const project = this.current(), library = this.library;
    if (!project || !library || project.id !== library.project) return;
    const marked = library.list().filter((asset) => asset.commit && !project.store.videoLinks(project.id, asset.id).length);
    if (!marked.length) return;
    const events = project.store.postEvents(project.id, { limit: 40 });
    for (const asset of marked) {
      const event = events.find((value) => value.commit?.includes(asset.commit!));
      if (event) project.store.linkVideoAsset(project.id, asset.id, event.id, 'illustration');
    }
    this.push();
  }

  private async importMedia(project: VideoProject, library: VideoLibrary) {
    const chosen = await dialog.showOpenDialog(this.win!, { properties: ['openFile'], filters: [
      { name: 'Images and clips', extensions: Object.keys(mediaTypes).map((ext) => ext.slice(1)) },
    ] });
    const path = chosen.filePaths[0];
    if (!path || chosen.canceled || this.current()?.id !== project.id) return;
    const mime = mediaTypes[extname(path).toLowerCase()];
    if (!mime || (await stat(path)).size > MAX_ASSET_BYTES) throw new Error('Choose a supported image or clip under 64 MB.');
    const bytes = new Uint8Array(await readFile(path));
    await this.run(async (signal) => {
      const probe = await this.studio.probe(bytes, mime);
      if (!probe) throw new Error('This media could not be decoded.');
      await library.save(bytes, probe, { kind: mime.startsWith('image/') ? 'still' : 'clip', mime,
        label: basename(path), origin: 'import' }, () => !signal.aborted && this.current()?.id === project.id);
      this.status = 'Imported for review.';
    });
  }

  private async seed(project: VideoProject, library: VideoLibrary, signal: AbortSignal) {
    if (!project.sample || project.preparedFixture || library.list().length >= tidepoolPanels.length) return;
    const events = project.store.postEvents(project.id, { limit: 15 });
    const mime = 'image/svg+xml';
    for (const panel of tidepoolPanels) {
      signal.throwIfAborted();
      const bytes = samplePanel(panel);
      const probe = await this.studio.probe(bytes, mime);
      if (!probe) throw new Error('The Tidepool fixture could not be drawn.');
      const item = await library.save(bytes, probe, { kind: 'still', mime, label: panel.title, origin: 'sample' },
        () => !signal.aborted && this.current()?.id === project.id);
      const event = events.find((value) => value.title.startsWith(panel.phase === 'failure' ? 'Polling' : 'Cached'));
      if (event) project.store.linkVideoAsset(project.id, item.id, event.id, 'illustration');
    }
  }

  private async analyze(project: VideoProject, library: VideoLibrary, id: string) {
    if (!this.visualEnabled || !project.client) throw new Error('Enable Sarvam visual analysis before sending a frame.');
    const client = project.client;
    const asset = library.find(id);
    if (asset.review !== 'approved') throw new Error('Review and approve this media before sending its keyframe.');
    if (asset.visual?.focusRegions) { this.status = 'Saved visual analysis is available.'; return; }
    await this.run(async (signal) => {
      await library.read(asset);
      const poster = await readFile(library.files(id).poster);
      const image = 'data:image/jpeg;base64,' + poster.toString('base64');
      const event = project.store.videoLinks(project.id, id)[0]?.eventId;
      const title = event && project.store.postEvents(project.id, { eventIds: [event], limit: 1 })[0]?.title;
      const result = await Promise.allSettled([client.scoreKeyframe(image, redactSecrets(title || 'An approved software development scene.'), signal),
        client.analyzeKeyframe(image, signal)]);
      signal.throwIfAborted();
      if (this.current()?.id !== project.id || library.find(id).review !== 'approved' || !this.visualEnabled) return;
      const [score, description] = result;
      if (score.status !== 'fulfilled' || description.status !== 'fulfilled') {
        const failed = [score.status === 'rejected' && 'Clef', description.status === 'rejected' && 'GLM'].filter(Boolean).join(' and ');
        throw new Error(failed + ' did not return a usable visual result. The local storyboard remains available.');
      }
      library.saveManifest({ ...library.find(id), visual: { ...score.value, ...description.value } });
      this.invalidatePreview();
      this.status = 'Saved visual analysis and focus suggestions.';
    });
  }

  private async makePlan(project: VideoProject, library: VideoLibrary) {
    await this.run(async (signal) => {
      const source = this.requireStory();
      await this.seed(project, library, signal);
      const candidates = this.state().media.filter((asset) => asset.review === 'approved');
      const present = await Promise.all(candidates.map((asset) => stat(library.files(asset.id).bytes)
        .then((file) => file.isFile()).catch(() => false)));
      const assets = candidates.filter((_, index) => present[index]);
      const pending = this.plan;
      const plan = await direct(source, assets, this.preset, project.sample, project.client?.directVideoChat.bind(project.client),
        signal, project.requireLiveDirector);
      signal.throwIfAborted();
      if (this.requireStory().fingerprint !== source.fingerprint) throw new Error('The verified draft changed.');
      const locks = pending?.beats.filter((beat) => beat.locked) ?? [];
      for (const beat of locks) {
        const index = plan.beats.findIndex((item) => item.sourceId === beat.sourceId);
        if (index >= 0) plan.beats[index] = beat;
        else if (plan.beats.length < 6) plan.beats.push(beat);
      }
      const reserved = new Set(locks.flatMap((beat) => beatShots(beat, assets,
        source.facts.find((fact) => fact.entity_id === beat.sourceId)).flatMap(shotAssetIds)));
      for (const beat of plan.beats) if (!beat.locked) {
        setBeatShots(beat, beatShots(beat).filter((shot) => !shotAssetIds(shot).some((id) => reserved.has(id))));
      }
      plan.style = pending?.style ?? this.style;
      if (pending) plan.id = pending.id;
      const narrated = await writeNarration(plan, source, assets, project.client?.directVideoChat.bind(project.client), signal);
      signal.throwIfAborted();
      if (this.requireStory().fingerprint !== source.fingerprint) throw new Error('The verified draft changed.');
      checkPlan(narrated, source, assets);
      this.save(project, narrated);
      this.status = plan.director === 'sarvam-105b' ? (narrated.beats.some((beat) => beat.spoken)
        ? 'Sarvam 105B directed the storyboard and wrote the verified narration.'
        : 'Sarvam 105B directed the storyboard. Narration uses the verified evidence wording.')
        : 'Local Director created this storyboard. Review each shot before previewing.';
    });
  }

  private save(project: VideoProject, plan: VideoPlan) {
    this.plan = refreshHook(plan);
    project.store.saveStoryboard(project.id, plan.draftId, plan.preset, this.plan);
    this.invalidatePreview();
  }

  private async edit(project: VideoProject, action: Extract<DeskAction, { beatId: string }>) {
    if (!this.plan) return;
    const plan = structuredClone(this.plan);
    const i = plan.beats.findIndex((beat) => beat.id === action.beatId);
    const beat = plan.beats[i];
    if (!beat) return;
    const source = this.requireStory();
    const media = this.state().media;
    const fact = source.facts.find((item) => item.entity_id === beat.sourceId);
    const shots = [...beatShots(beat, media, fact)];
    if (action.type !== 'lock' && beat.locked) throw new Error('Unlock this shot before editing it.');
    switch (action.type) {
      case 'drop': if (plan.beats.length > 1) plan.beats.splice(i, 1); break;
      case 'lock': beat.locked = !beat.locked; break;
      case 'move': {
        if (action.delta !== 1 && action.delta !== -1) return;
        const next = i + action.delta;
        if (next >= 0 && next < plan.beats.length && !plan.beats[next]!.locked) {
          plan.beats[i] = plan.beats[next]!;
          plan.beats[next] = beat;
        }
        break;
      }
      case 'shot': {
        const selected = media.find((asset) => asset.id === action.assetId);
        if (action.assetId !== null && (!selected || !fact || !eligibleShot(selected, fact))) throw new Error('Choose approved media linked to the right event, or an evidence card.');
        const index = action.index ?? 0;
        if (!Number.isInteger(index) || index < 0 || index > shots.length || index >= 3) return;
        const otherBeats = plan.beats.filter((item) => item !== beat).flatMap((item) => beatShots(item));
        if (selected && [...otherBeats, ...shots.filter((_, i) => i !== index)].some((shot) => shotAssetIds(shot).includes(selected.id))) {
          throw new Error('That media is already used elsewhere in the storyboard.');
        }
        if (selected && fact) shots.splice(index, 1, makeShot(selected, fact, beat.seconds));
        else shots.splice(index, 1);
        setBeatShots(beat, shots);
        break;
      }
      case 'shot-composition': {
        const shot = shots[action.index];
        if (!shot || !fact || !Number.isInteger(action.index) || typeof action.split !== 'boolean' ||
          action.facecamId !== null && typeof action.facecamId !== 'string') return;
        const composition = { ...shot, facecamId: action.facecamId ?? undefined,
          layout: action.facecamId ? action.split ? 'screen_candid_split' as const : 'screen_with_facecam' as const : 'focused_screen' as const };
        const issue = shotProblem(composition, fact, media);
        if (issue) throw new Error(issue);
        const otherShots = [...shots.filter((_, index) => index !== action.index), ...plan.beats.filter((item) => item !== beat)
          .flatMap((item) => beatShots(item))];
        if (action.facecamId && otherShots.some((other) => shotAssetIds(other).includes(action.facecamId!))) {
          throw new Error('That candid clip is already used elsewhere in the storyboard.');
        }
        shots[action.index] = composition;
        setBeatShots(beat, shots);
        break;
      }
      case 'trim': {
        const index = action.index ?? 0;
        const shot = shots[index];
        const asset = media.find((asset) => asset.id === shot?.assetId);
        beat.seconds = action.seconds;
        const cue = action.reveal;
        if (cue && (asset?.kind !== 'clip' ||
          !Number.isFinite(cue.at) || cue.at < action.from || cue.at >= action.to - 1 / 30 ||
          typeof cue.phrase !== 'string' || !cue.phrase.trim() || cue.phrase.length > 80 ||
          !spokenLine(beat).toLocaleLowerCase().includes(cue.phrase.trim().toLocaleLowerCase()))) {
          throw new Error('Mark a reveal inside the clip trim and enter a phrase from the spoken line.');
        }
        if (shot && asset?.kind === 'clip') {
          if (!Number.isFinite(action.from) || !Number.isFinite(action.to) || action.from < 0 ||
            action.to <= action.from || action.from >= asset.seconds || action.to > asset.seconds + 0.0005) {
            throw new Error('Choose a valid trim within the approved clip.');
          }
          const to = Math.min(action.to, asset.seconds) * 1000;
          const marker = visualCues(asset).find((item) => item.id === shot.reveal?.sourceCueId);
          shots[index] = { ...shot, sourceFromMs: action.from * 1000, sourceToMs: to,
            reveal: marker && marker.sourceTimeMs >= action.from * 1000 && marker.sourceTimeMs < to ? shot.reveal : undefined,
            manualCue: cue ? { at: cue.at, phrase: cue.phrase.trim() } : undefined };
        }
        setBeatShots(beat, shots);
        break;
      }
      default: return;
    }
    if (!Number.isFinite(beat.seconds) || beat.seconds < 2 || beat.seconds > 15) {
      throw new Error('Choose a valid duration and trim within the approved shot.');
    }
    if ((action.type === 'drop' || action.type === 'move') && (plan.beats.length !== this.plan.beats.length ||
      plan.beats.some((item, index) => item.id !== this.plan?.beats[index]?.id))) {
      for (const item of plan.beats) {
        if (item.spoken) this.recorded.delete(item.id);
        delete item.spoken;
        delete item.prosody;
        if (item.reveal && !item.line.toLowerCase().includes(item.reveal.phrase.toLowerCase())) delete item.reveal;
        for (const shot of item.shots ?? []) {
          if (shot.manualCue && !item.line.toLowerCase().includes(shot.manualCue.phrase.toLowerCase())) delete shot.manualCue;
        }
      }
      this.status = 'Narration uses the verified evidence wording after the sequence edit. Regenerate to rewrite the transitions.';
    }
    this.save(project, plan);
  }

  private async recording(beatId: string) {
    if (!this.plan?.beats.some((beat) => beat.id === beatId)) return;
    const project = this.viewProject;
    const choice = await dialog.showOpenDialog(this.win!, { properties: ['openFile'],
      filters: [{ name: 'Narration take', extensions: ['wav', 'mp3', 'm4a', 'ogg', 'webm'] }] });
    const path = choice.filePaths[0];
    if (!path || choice.canceled || project !== this.viewProject) return;
    if ((await stat(path)).size > 6_000_000) throw new Error('Use a narration take below 6 MB.');
    this.recorded.set(beatId, new Uint8Array(await readFile(path)));
    this.invalidatePreview();
    this.status = 'Narration take attached to this beat.';
  }

  private fingerprint(source: VideoSource, plan: VideoPlan, assets: MediaAsset[]) {
    return hash(JSON.stringify([source.fingerprint, plan, this.format, this.narration, this.alignEnabled, plan.style ?? this.style,
      plan.beats.map((beat) => [beatShots(beat).flatMap(shotAssetIds).map((id) => assets.find((asset) => asset.id === id)),
        this.recorded.has(beat.id) ? hash(this.recorded.get(beat.id)!) : null])]));
  }

  private async render(project: VideoProject, library: VideoLibrary, exporting: boolean) {
    const plan = this.plan;
    if (!plan) throw new Error('Generate a storyboard first.');
    const source = this.requireStory();
    const assets = this.state().media;
    const fingerprint = this.fingerprint(source, plan, assets);
    if (exporting && this.preview?.fingerprint !== fingerprint) throw new Error('Preview the current storyboard before exporting.');
    const sampleOutput = project.sample && plan.sample && process.env.CHIRP_DEMO_EXPORT_DIR
      ? join(process.env.CHIRP_DEMO_EXPORT_DIR, 'Chirp-Tidepool-Sample.mp4') : undefined;
    const name = project.sample ? 'Chirp-Sample' : 'Chirp-Build-Video';
    const suffix = this.format === 'landscape_16_9' ? '-16x9' : '-9x16';
    const path = exporting ? sampleOutput ?? (await dialog.showSaveDialog(this.win!, { title: 'Export reviewed video',
      defaultPath: name + suffix + '.mp4',
      filters: [{ name: 'MP4 video', extensions: ['mp4'] }] })).filePath : undefined;
    if (exporting && !path) return;
    const job = randomUUID();
    project.store.startVideoRender(project.id, job, plan.id, fingerprint, exporting ? 'export' : 'preview');
    await this.run(async (signal) => {
      try {
        await this.finishRender(project, library, source, plan, assets, fingerprint, exporting, path, signal);
        project.store.finishVideoRender(project.id, job, 'done');
      } catch (error) {
        project.store.finishVideoRender(project.id, job, signal.aborted ? 'cancelled' : 'failed', 'The render did not complete.');
        throw error;
      }
    });
  }

  private async finishRender(project: VideoProject, library: VideoLibrary, source: VideoSource, plan: VideoPlan,
    assets: MediaAsset[], fingerprint: string, exporting: boolean, path: string | undefined, signal: AbortSignal) {
      this.status = exporting ? 'Rendering the final MP4…' : 'Rendering preview…';
      this.progress = 0;
      this.push();
      const shots: RenderShot[] = [];
      const parts: AudioPart[][] = [];
      const warnings: string[] = [];
      const playable = structuredClone(plan);
      const loaded = new Map<string, Uint8Array>();
      for (const beat of playable.beats) {
        const fact = source.facts.find((item) => item.entity_id === beat.sourceId);
        if (!fact) continue;
        const available = [];
        for (const shot of beatShots(beat, assets, fact)) {
          const issue = shotProblem(shot, fact, assets);
          if (issue) {
            warnings.push(issue + ' Used other reviewed evidence.');
            continue;
          }
          try {
            for (const id of shotAssetIds(shot)) {
              signal.throwIfAborted();
              if (!loaded.has(id)) loaded.set(id, await library.read(assets.find((asset) => asset.id === id)!));
            }
          } catch {
            signal.throwIfAborted();
            warnings.push(`Media ${shot.assetId} could not be read. Used other reviewed evidence.`);
            continue;
          }
          available.push(shot);
        }
        setBeatShots(beat, available);
      }
      checkPlan(playable, source, assets);
      if (exporting && JSON.stringify(warnings) !== JSON.stringify(this.preview?.assetWarnings)) {
        throw new Error('The reviewed media changed. Preview the storyboard again before exporting.');
      }
      const editorial = await writeNarration(playable, source, assets);
      for (const [index, beat] of plan.beats.entries()) {
        signal.throwIfAborted();
        const normalized = editorial.beats[index]!;
        const fact = source.facts.find((item) => item.entity_id === beat.sourceId)!;
        const prosody = beat.prosody ?? editorial.beats[index]!.prosody!;
        parts.push(await this.narrate(project, plan, beat, prosody, signal));
        const renderMedia = (asset: MediaAsset) => ({ kind: asset.kind, mime: asset.mime, bytes: loaded.get(asset.id)!,
          note: shotNote(asset), seconds: asset.seconds });
        const visuals: RenderVisual[] = beatShots(normalized).map((shot) => {
          const asset = assets.find((item) => item.id === shot.assetId)!;
          const facecam = assets.find((item) => item.id === shot.facecamId);
          const focus = focusRegions(asset).find((item) => item.confidence >= 0.7 &&
            (item.id === 'manual' || item.id === shot.focusRegionId));
          const marker = visualCues(asset).find((cue) => cue.id === shot.reveal?.sourceCueId);
          const outcome = shot.role === 'success' || shot.role === 'failure' || shot.role === 'metric' ? shot.role : undefined;
          const reveal = shot.manualCue ? { at: shot.manualCue.at, phrases: [shot.manualCue.phrase], outcome } :
            marker ? { at: marker.sourceTimeMs / 1000, phrases: [shot.reveal!.spokenPhrase, ...marker.phrases], outcome } :
            asset.reveal && (outcome || plan.version === 1) ? { at: asset.reveal.at, phrases: asset.reveal.words, outcome } : undefined;
          // Older storyboards can still use a previously reviewed clip without a cue.
          const visual = plan.version === 1 && !reveal && outcome ? { ...shot, role: 'evidence' as const } : shot;
          return { shot: visual, media: renderMedia(asset), reveal, focus: focus?.rect, facecam: facecam && renderMedia(facecam) };
        });
        shots.push({ beat: normalized, visuals, metrics: metricsFor(fact) });
      }
      let audio: StoryAudio | undefined;
      if (this.narration !== 'captions') {
        const assembled = await this.studio.assemble(parts, signal);
        if (!assembled?.storyAudio) throw new Error('Could not assemble the narration.');
        const words: SpokenWord[] = [];
        if (this.narration === 'stock' && this.alignEnabled) for (const section of alignmentClips(assembled.bytes, assembled.storyAudio.frames)) {
          const result = await this.align(project, section.bytes, signal);
          words.push(...(result ?? []).map((word) => ({ ...word, start: word.start + section.offset, end: word.end + section.offset })));
        }
        audio = { bytes: assembled.bytes, ...assembled.storyAudio, ...(words.length ? { words } : {}) };
      }
      const result = await this.studio.render({ title: plan.title, opening: openingForPlan(plan, source.projectName), style: plan.style ?? this.style,
        sample: plan.sample, format: this.format, preview: !exporting, shots, audio, warnings },
        (progress) => { this.progress = progress; this.push(); }, signal);
      signal.throwIfAborted();
      if (!result || this.current()?.id !== project.id || this.plan !== plan ||
        this.fingerprint(this.requireStory(), plan, this.state().media) !== fingerprint) throw new Error('The storyboard changed during rendering.');
      for (const asset of assets.filter((item) => loaded.has(item.id))) {
        signal.throwIfAborted();
        await library.read(asset);
      }
      if (path) {
        const temporary = path + '.' + randomUUID() + '.pending';
        try {
          await writeFile(temporary, result.bytes, { flag: 'wx' });
          signal.throwIfAborted();
          if (this.fingerprint(this.requireStory(), plan, this.state().media) !== fingerprint) throw new Error('The reviewed storyboard changed.');
          await rename(temporary, path);
        } finally { await rm(temporary, { force: true }).catch(() => {}); }
        this.status = 'Exported ' + basename(path) + '.';
      } else {
        this.preview = { id: randomUUID(), bytes: result.bytes, fingerprint, syncedReveals: result.syncedReveals ?? 0,
          diagnostics: result.diagnostics, assetWarnings: warnings };
        this.status = result.syncedReveals ? 'Reveal synced to narration. Watch the preview, then export.'
          : warnings.length ? 'Watch the preview. Unavailable shots were replaced with reviewed evidence cards.'
          : 'Watch the preview, then export.';
      }
  }

  private async narrate(project: VideoProject, plan: VideoPlan, beat: VideoPlan['beats'][number],
    prosody: NonNullable<VideoPlan['beats'][number]['prosody']>, signal: AbortSignal): Promise<AudioPart[]> {
    if (this.narration === 'captions') return [];
    if (this.narration === 'recorded') {
      const take = this.recorded.get(beat.id);
      if (!take) throw new Error('Attach a narration take to each beat, or choose captions.');
      return [{ bytes: take, pauseAfterMs: prosody.clauses.at(-1)!.pauseAfterMs }];
    }
    const parts: AudioPart[] = [];
    const pitch = prosody.delivery === 'animated' ? 0.12 : prosody.delivery === 'warm' ? 0.05 : 0.08;
    for (const clause of prosody.clauses) {
      const key = hash(JSON.stringify([project.id, plan.language, clause.text, clause.pace, pitch, 'bulbul:v4-flash', !!project.client]));
      let bytes = this.spoken.get(key);
      if (!bytes) {
        bytes = project.client ? await project.client.narration(clause.text, plan.language === 'hinglish' ? 'hi-IN' : 'en-IN', signal,
          { pace: clause.pace, pitch }) : project.sample ? await sampleNarration(clause.text, signal, Math.round((clause.pace - 1) * 9)) : undefined;
        if (!bytes) throw new Error('Stock narration is unavailable. Choose captions or use a recorded take.');
        if (this.spoken.size >= 32) this.spoken.delete(this.spoken.keys().next().value!);
        this.spoken.set(key, bytes);
      }
      parts.push({ bytes, pauseAfterMs: clause.pauseAfterMs });
    }
    return parts;
  }

  private async align(project: VideoProject, audio: Uint8Array, signal: AbortSignal) {
    if (!this.alignEnabled || !project.client) return;
    const key = hash(audio);
    if (this.aligned.has(key)) return this.aligned.get(key);
    try {
      const words = await project.client.alignNarration(audio, signal);
      if (this.aligned.size >= 32) this.aligned.delete(this.aligned.keys().next().value!);
      this.aligned.set(key, words);
      return words;
    } catch { signal.throwIfAborted(); this.aligned.set(key, undefined); }
  }

  private async run(job: (signal: AbortSignal) => Promise<void>) {
    if (this.busy) throw new Error('Another video operation is running.');
    const active = this.busy = new AbortController();
    this.push();
    try { await job(active.signal); }
    finally {
      if (this.busy === active) { this.busy = null; this.progress = null; }
      this.push();
    }
  }

  async serve(request: Request): Promise<Response> {
    const url = new URL(request.url), id = url.pathname.slice(1);
    if (!assetId.test(id)) return new Response(null, { status: 404 });
    if (url.hostname === 'preview' && this.preview?.id === id) {
      const bytes = this.preview.bytes;
      const range = request.headers.get('range'), part = piece(range, bytes.length);
      if (!part) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${bytes.length}` } });
      return new Response(new Uint8Array(bytes.subarray(part.from, part.to + 1)), responseHeaders('video/mp4', bytes.length, range, part));
    }
    try {
      const library = this.library;
      if (!library || (url.hostname !== 'media' && url.hostname !== 'poster') || this.current()?.id !== library.project) throw new Error();
      const asset = library.find(id);
      const paths = library.files(asset.id);
      const path = url.hostname === 'poster' ? paths.poster : paths.bytes;
      const size = (await stat(path)).size;
      if (this.current()?.id !== library.project) throw new Error();
      const range = request.headers.get('range'), part = piece(range, size);
      if (!part) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
      return new Response(Readable.toWeb(createReadStream(path, { start: part.from, end: part.to })) as ReadableStream,
        responseHeaders(url.hostname === 'poster' ? 'image/jpeg' : asset.mime, size, range, part));
    } catch { return new Response(null, { status: 404 }); }
  }
}

function responseHeaders(mime: string, size: number, range: string | null, part: { from: number; to: number }): ResponseInit {
  return { status: range ? 206 : 200, headers: { 'content-type': mime, 'content-length': String(part.to - part.from + 1),
    'accept-ranges': 'bytes', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
    ...(range ? { 'content-range': `bytes ${part.from}-${part.to}/${size}` } : {}) } };
}
