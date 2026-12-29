import { app, clipboard, dialog, globalShortcut, ipcMain, Menu, nativeImage, nativeTheme, protocol, safeStorage, shell, systemPreferences } from 'electron';
import { createReadStream, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdir, readFile, realpath, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { MockBrain, SarvamBrain } from '../core/brain';
import { loadApiKey } from '../core/config';
import { redactContext } from '../core/redact';
import { SarvamClient, SarvamError } from '../core/sarvam';
import { plan } from '../core/story';
import { frontier, locate, snapshot } from '../memory/git';
import { MemoryStore } from '../memory/store';
import type { MemoryQuestion, ProjectLocation } from '../memory/types';
import { MemoryWorker } from '../memory/worker';
import { PostService } from '../posts/service';
import { DemoPostClient, demoProject, seedDemoPosts } from '../posts/demo';
import { standInFor, type Look } from '../shared/ipc';
import { cleanPrefs, keysLabel, PACE, type Prefs } from '../shared/prefs';
import type { SettingsAction, SettingsView } from '../shared/settings-ipc';
import type { Brain, Clip, Language, Line, Moment, Speech } from '../shared/types';
import { collectContext, gitAvailable, isRepo } from '../watch/git';
import { Nudger } from '../watch/nudger';
import { parseAction, parseDrag, parseRect } from './actions';
import { Badge } from './badge';
import { isAllowedUrl } from './compose';
import { Controller, savedLine, type Question } from './controller';
import { Diary, type DiaryAccess } from './diary';
import { MemoryDiary } from './memory-diary';
import { readDockWidth } from './dock';
import { Settings, type KeyVault } from './settings';
import { SettingsWindow } from './settings-window';
import { DEMO_PROJECT, JudgeDemo } from './judge';
import { ChirpTray } from './tray';
import { Camera } from './picture';
import { isSample, Preview } from './preview';
import { piece, Reel } from './reel';
import { Studio } from './studio';
import { PerchWindow } from './window';
import { VideoDesk } from './video-desk';
import { headHash } from '../watch/git';
import { copyVideoFixture, fixtureDatabase } from '../video/fixture';
import type { Preset } from '../video/types';

/** Shows the character on its own with made-up content: no key, folder or commits. The packaged preview sets this in its package.json. */
const fixtureDirectory = process.argv.find((arg) => arg.startsWith('--video-fixture='))?.slice('--video-fixture='.length);
const fixtureProfile = fixtureDirectory ? mkdtempSync(join(app.getPath('temp'), 'chirp-director-session-')) : null;
if (fixtureProfile && !process.argv.some((arg) => arg.startsWith('--user-data-dir'))) app.setPath('userData', fixtureProfile);
const liveFixtureDirector = !!fixtureDirectory && process.argv.includes('--live-director');
const demo = process.argv.includes('--demo') || !!fixtureDirectory;
const preview = demo || process.argv.includes('--preview') || JSON.parse(readFileSync(join(app.getAppPath(), 'package.json'), 'utf8')).preview === true;
const forcedMock = preview || process.argv.includes('--mock');
/** Filming aid: every commit can nudge, instead of one nudge per couple of hours. */
const noCooldown = process.argv.includes('--no-cooldown');
const KEY_PAGE = 'https://dashboard.sarvam.ai';
const mac = process.platform === 'darwin';
// An app started from Finder doesn't get the shell's PATH, which is where Homebrew's Git is.
if (mac && app.isPackaged) process.env.PATH = [process.env.PATH, '/opt/homebrew/bin', '/usr/local/bin'].filter(Boolean).join(':');
/** Past this many, only the user adds clips. */
const MANY_CLIPS = 60;

/** Something to tell the user as it is. */
class Plain extends Error {}

protocol.registerSchemesAsPrivileged([
  { scheme: 'chirp-clip', privileges: { standard: true, secure: true, stream: true } },
  { scheme: 'chirp-video', privileges: { standard: true, secure: true, stream: true } },
]);

function friendly(e: unknown): string {
  if (e instanceof Plain) return e.message;
  return e instanceof SarvamError ? e.friendly : 'Something went wrong on my side. Try again in a moment.';
}

function vault(): KeyVault | null {
  if (!safeStorage.isEncryptionAvailable()) return null;
  // On Linux without a keyring, "encryption" uses a fixed password.
  if (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text') return null;
  return {
    encrypt: (plain) => safeStorage.encryptString(plain).toString('base64'),
    decrypt: (cipher) => safeStorage.decryptString(Buffer.from(cipher, 'base64')),
  };
}

async function start() {
  const data = fixtureProfile ?? app.getPath('userData');
  const fixture = fixtureDirectory ? await copyVideoFixture(fixtureDirectory, data) : null;
  const settings = new Settings(join(data, 'settings.json'), vault());
  const envKey = forcedMock ? null : loadApiKey([app.getAppPath(), process.cwd()]);
  const fixtureDirectorKey = liveFixtureDirector ? loadApiKey([app.getAppPath(), process.cwd()]) : null;
  if (liveFixtureDirector && !fixtureDirectorKey) throw new Plain('Set SARVAM_API_KEY or launch from the Chirp folder with its .env file to test the live Director.');
  const apiKey = () => settings.key ?? envKey;
  /** Sample text instead of Sarvam. */
  const mock = () => forcedMock || (settings.sample && !apiKey());

  let cached: { key: string | null; suffix: string; brain: Brain } | null = null;
  const brain = (): Brain => {
    const key = mock() ? null : apiKey();
    const { suffix } = settings;
    if (!cached || cached.key !== key || cached.suffix !== suffix) {
      if (!mock() && !key) throw new Error('No Sarvam key yet');
      cached = { key, suffix, brain: show ? show.brain(suffix) : key ? new SarvamBrain(new SarvamClient(key), { suffix }) : new MockBrain({ suffix }) };
    }
    return cached.brain;
  };

  /** The preview only borrows a folder's name, so it is kept apart from the real setting. */
  let pretendFolder: string | null = demo ? demoProject : null;
  const folder = () => (preview ? pretendFolder : settings.folder);
  const setup = () => ({ hasKey: mock() || !!apiKey(), ...(mock() && !forcedMock ? { sample: true } : {}), folder: folder(), ...(preview ? { pretend: true } : {}), ...(settings.replay ? {} : { offerReplay: true }) });
  const isSetUp = () => { const s = setup(); return s.hasKey && !!s.folder; };

  /** The demo with the made-up project, while it is open. It covers the real project without touching it. */
  let judge: JudgeDemo | null = null;
  const language = () => judge?.language ?? settings.language;

  const show = preview ? new Preview({
    language: () => settings.language,
    waiting: () => diary.waiting().length,
    pushy: () => settings.prefs.pushy,
    nudge: (n) => controller.onNudge(n, samplePicture()),
    question: (q) => void ask(q),
    asleep: () => { if (controller.state.view === 'setup' && !controller.state.change) controller.hide(); },
  }) : null;
  const samplePicture = () => camera.file(join(__dirname, 'renderer', 'assets', 'sample.png'));
  let diary: DiaryAccess = new Diary();
  let diaryFolder: string | null = null;
  let memoryStore: MemoryStore | null = null;
  let memoryProject: { id: string; location: ProjectLocation; folder: string } | null = null;
  let memoryWorker: MemoryWorker | null = null;
  let memoryBusy = false;
  let memoryProblem: string | null = null;
  let watchGeneration = 0;

  const look = (): Look => {
    const { size, napSize, text, calm, contrast, voice, volume, tellKeys, clipKeys, clipSeconds, hears } = settings.prefs;
    return { size, napSize, text, calm, contrast, voice, volume, tellKeys, clipKeys, clipSeconds, hears };
  };
  const perch = new PerchWindow(settings.spot, await readDockWidth(), (spot) => { settings.spot = spot; settingsWindow.refresh(); }, look());
  mkdirSync(data, { recursive: true });
  let demoPosts: PostService | null = null;
  let demoProjectId: string | null = null;
  if (demo) {
    const store = (memoryStore = new MemoryStore(fixture ? join(data, fixtureDatabase) : ':memory:'));
    const id = demoProjectId = fixture?.projectId ?? seedDemoPosts(store);
    diary = new MemoryDiary(store, id, join(data, 'diary-posters'), [], () => {});
    demoPosts = new PostService(store, id, new DemoPostClient(), '#BuildInPublic');
  }
  const folderPicture = join(data, 'folder.png');
  writeFileSync(folderPicture, readFileSync(join(__dirname, 'renderer', 'assets', 'folder.png')));
  const badge = new Badge({ get: () => settings.badge, set: (r) => { settings.badge = r; } }, folderPicture, join(data, 'icons'));

  const reel = new Reel(process.env.CHIRP_CLIPS ?? (demo ? join(data, 'clips') : join(app.getPath('videos'), 'Chirp')));
  const project = () => basename(folder() ?? '') || 'project';
  let replayPaused = false;
  const showDot = (saved = false) => perch.replay(!settings.replay || !folder() ? 'off' : saved ? 'saved' : studio.keeping ? 'on' : 'paused');
  const studio = new Studio(() => showDot());
  const openSampleSource = async (preset: Preset) => {
    const service = demoPosts!;
    const saved = fixture?.drafts[preset];
    if (saved) return () => service.videoSource(saved.planId, saved.draftId);
    const result = await service.start({ category: preset, platform: 'linkedin', language: 'english', tone: 'storytelling' }, true);
    if (result.kind !== 'ready' || !result.draft.revisionId) throw new Error('The Tidepool sample draft is unavailable.');
    const revision = result.draft.revisionId;
    return () => service.videoSource(result.id, revision);
  };
  const video = new VideoDesk(data, () => {
    const store = memoryStore;
    const id = demoProjectId ?? memoryProject?.id;
    if (!store || !id) return null;
    const key = fixtureDirectorKey ?? (mock() ? null : apiKey());
    return { id, store, sample: demo, client: key ? new SarvamClient(key) : null,
      preparedFixture: !!fixture, requireLiveDirector: liveFixtureDirector,
      ...(demoPosts && { sampleSource: openSampleSource }),
    };
  }, (on, microphone) => tray.capture(on, microphone));
  perch.win.webContents.on('audio-state-changed', (event) => video.setCompanionAudible(event.audible));
  protocol.handle('chirp-video', (request) => video.serve(request));
  const watchScreen = () => {
    studio.keep(settings.replay && !replayPaused && !settings.paused && !!folder(), settings.prefs.clipSeconds);
    showDot();
  };

  /** The last half minute of the screen, or null when there is none to be had. */
  async function capture(about: string, held = false): Promise<Clip | null> {
    try {
      const footage = await studio.save(held);
      if (!footage) return null;
      const clip = await reel.keep(footage, project(), about);
      showDot(true);
      setTimeout(showDot, 2500);
      return clip;
    } catch (e) {
      console.error('Chirp: the clip was not saved.', e);
      return null;
    }
  }
  /** Chirp films by itself only until there is plenty. */
  const candid = async (moment: Moment): Promise<Clip | null> => {
    if (!settings.prefs.candid || moment.kind === 'logged' || diary.all().filter((e) => e.clip).length >= MANY_CLIPS) return null;
    return capture(basename(moment.file), moment.kind === 'results');
  };
  const binClip = (clip: Clip) => { if (reel.owns(clip.file)) void shell.trashItem(clip.file).catch(() => {}); };
  /** Every question comes with what was on the screen, if that is being kept. */
  async function ask(q: Question) {
    const projectFolder = folder();
    const generation = watchGeneration;
    const asked = { ...q, clip: q.clip ?? (await candid(q.moment)) };
    if (judge || projectFolder !== folder() || generation !== watchGeneration) {
      if (asked.clip) binClip(asked.clip);
      return;
    }
    if (!controller.onQuestion(asked)) controller.shelve(asked);
  }

  /** From the shortcut: something just happened. */
  let saving = false;
  async function saveClip() {
    endDemo();
    if (!folder()) return controller.showSetup();
    if (!settings.replay) return controller.showReplay('offer');
    if (!Studio.allowed()) return controller.showReplay('blocked');
    if (saving) return;
    saving = true;
    const clip = await capture('').finally(() => { saving = false; });
    if (!clip) return controller.showError(new Plain(replayPaused || settings.paused ? 'The replay is paused, so there was nothing to save. Click the dot on my folder to start it again.' : "I couldn't save that one. The replay may only just have started."));
    const line = settings.language === 'english' ? { text: 'Got it on film! What just happened?', spoken: 'Got it on film! What just happened?' }
      : { text: 'Clip mil gayi! Abhi kya hua?', spoken: 'Clip मिल गई! अभी क्या हुआ?' };
    await ask({ moment: { kind: 'logged' }, line: line.text, speech: null, clip });
    if (controller.state.view === 'ask' && controller.state.line === line.text) void aloud(line);
  }

  async function turnReplay(on: boolean, tell = true) {
    settings.replay = on;
    replayPaused = false;
    if (on && !Studio.allowed()) await Studio.askPermission();
    watchScreen();
    updateTray();
    if (on && (tell || !Studio.allowed())) controller.showReplay(Studio.allowed() ? 'on' : 'blocked');
  }

  async function film(progress: (part: number) => void) {
    const there = await Promise.all(diary.all().map((e) => reel.exists(e.clip)));
    const story = plan(diary.all().filter((_, i) => there[i]), project());
    if (!story) throw new Plain(settings.replay ? `No clips yet. Press ${keysLabel(settings.prefs.clipKeys, mac)} when something happens, and I'll keep the last ${settings.prefs.clipSeconds} seconds.` : 'No clips yet. Turn on the instant replay first, from my menu.');
    const clips = await Promise.all(story.used.map((e) => readFile(e.clip!.file)));
    const footage = await studio.film({ shots: story.shots, clips, nest: project(), sample: !!show && story.used.some((e) => isSample(e.answer)) }, progress);
    return { clip: await reel.keep(footage, project(), 'short'), moments: story.used.length };
  }

  protocol.handle('chirp-clip', async (request) => {
    const file = decodeURIComponent(new URL(request.url).pathname.slice(1));
    const size = reel.owns(file) ? await stat(file).then((s) => s.size, () => 0) : 0;
    if (!size) return new Response(null, { status: 404 });
    const range = request.headers.get('range');
    const part = piece(range, size);
    if (!part) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
    return new Response(Readable.toWeb(createReadStream(file, { start: part.from, end: part.to })) as ReadableStream, {
      status: range ? 206 : 200,
      headers: { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'content-length': String(part.to - part.from + 1), ...(range ? { 'content-range': `bytes ${part.from}-${part.to}/${size}` } : {}) },
    });
  });

  const settle = () => {
    const f = folder();
    if (judge) perch.nest(DEMO_PROJECT, true, judge.label);
    else perch.nest(f && (basename(f) || f), settings.nap);
    void badge.on(settings.paused ? null : f);
    watchScreen();
  };
  const camera = new Camera(perch.win, perch.glass);
  let nudger: Nudger | null = null;
  let lastProblem: Error | null = null;
  let nudged = false;

  const controller = new Controller({
    openVideo: (source) => video.open(source),
    posts: () => {
      if (judge) return null;
      if (demoPosts) return demoPosts;
      const project = memoryProject;
      const store = memoryStore;
      const key = apiKey();
      if (!project || !store || !key || mock()) return null;
      return new PostService(store, project.id, new SarvamClient(key), settings.suffix,
        () => settings.folder === project.folder && memoryProject?.id === project.id && apiKey() === key);
    },
    push: (s) => {
      perch.push(s);
      if (s.view === 'saved') void aloud(savedLine(s.waiting, language()));
      if (s.view === 'hidden' && isSetUp()) show?.dismissed();
    },
    brain: () => judge?.brain ?? brain(),
    redact: redactContext,
    friendly,
    isKeyProblem: (e) => e instanceof SarvamError && (e.status === 401 || e.status === 403),
    setup,
    binClip,
    film,
    copy: (text) => clipboard.writeText(text),
    openExternal: async (url) => {
      if (!isAllowedUrl(url)) throw new Error('Refused to open an unexpected address');
      await shell.openExternal(url);
    },
    copyPicture: (p) => camera.copy(p),
    listWindows: () => camera.windows(),
    takeWindow: (id) => camera.window(id),
    language,
    diary: () => judge?.diary ?? diary,
    home: () => demoHome(),
    patient: () => judge !== null,
    recentWork: async () => {
      if (judge) return judge.recentWork();
      if (show) return show.recentWork();
      const path = settings.folder!;
      const since = settings.storeFor(path).get().lastPostHash;
      const ctx = await collectContext(path, { trigger: 'forced', since });
      return ctx.commits.length ? ctx : collectContext(path, { trigger: 'forced' });
    },
    postPicture: () => (show || judge ? samplePicture() : null),
    hears: () => settings.prefs.hears,
    names: (m) => [basename(folder() ?? ''), ...('file' in m ? [basename(m.file)] : [])],
    posted: () => { if (judge) return; show?.posted(); void nudger?.posted(); },
    forceNudge: async () => {
      if (!nudger) return;
      lastProblem = null;
      nudged = false;
      await nudger.forceNudge();
      if (!nudged && lastProblem) throw lastProblem;
    },
  });

  const tray = new ChirpTray({
    summon: () => summon(),
    nudge: () => (judge ? controller.hide() : show ? show.next() : void controller.force()),
    writePost: () => (judge || isSetUp() ? void controller.writePost() : controller.showSetup()),
    openDiary: () => controller.showDiary(),
    pickFolder: () => { endDemo(); controller.showSetup(undefined, true); },
    openSettings: () => settingsWindow.open(),
    toggleMute: () => toggleMute(),
    tour: () => { endDemo(); controller.showTour('tour'); },
    demo: () => startDemo(),
    togglePause: () => { settings.paused = !settings.paused; settle(); watch(); },
    toggleReplay: () => void turnReplay(!settings.replay),
    saveClip: () => { if (!video.pinIfCapturing()) void saveClip(); },
    makeShort: () => { endDemo(); void controller.makeShort(); },
    videoDesk: () => { void video.open().catch((error) => controller.showError(new Plain(friendly(error)))); },
    stopVideoCapture: () => video.pause(),
    openClips: () => openClips(),
    startOver: () => { endDemo(); show?.stop(); pretendFolder = null; diary = new Diary(); settle(); controller.showTour('welcome'); },
  });
  const updateTray = () => {
    if (show) tray.preview(settings.prefs);
    else tray.update({ folder: settings.folder, paused: settings.paused, prefs: settings.prefs, problem: lastProblem && friendly(lastProblem) });
    settingsWindow.refresh();
  };
  const openClips = () => void mkdir(reel.folder(project()), { recursive: true }).then(() => shell.openPath(reel.folder(project())));

  // ---- settings ----
  let problem: SettingsView['problem'] = null;
  const canStartAtLogin = app.isPackaged && process.platform !== 'linux';
  const settingsWindow = new SettingsWindow(() => ({
    prefs: settings.prefs, folder: folder(), key: apiKey() ? 'saved' : mock() ? 'sample' : 'none', pretend: preview,
    memory: {
      enabled: !!(memoryProject && memoryStore?.state(memoryProject.id).enabled),
      available: !!memoryProject && !mock(),
      busy: memoryBusy,
      issue: memoryProblem ?? (memoryProject && memoryStore?.state(memoryProject.id).issue) ?? null,
    },
    login: canStartAtLogin ? app.getLoginItemSettings().openAtLogin : null, moved: settings.spot !== null, problem,
  }), (a) => { problem = null; changeSettings(a); updateTray(); });

  function changeSettings(a: SettingsAction) {
    switch (a.type) {
      case 'prefs': return changePrefs(a.prefs);
      case 'key': if (!saveKey(a.key)) problem = { about: 'key', text: NOT_A_KEY }; return;
      case 'login': return app.setLoginItemSettings({ openAtLogin: a.on });
      case 'memory': return void changeMemory(a.folder, a.enabled);
      case 'memory-retry': {
        if (!memoryStore || !memoryProject || a.folder !== memoryProject.folder) return;
        memoryStore.retry(memoryProject.id);
        restartMemory();
        return;
      }
      case 'folder': endDemo(); return controller.showSetup(undefined, true);
      case 'tour': settingsWindow.close(); endDemo(); return controller.showTour('tour');
      case 'clips': return openClips();
      case 'video-studio': return void video.open().catch((error) => controller.showError(new Plain(friendly(error))));
      case 'get-key': return void shell.openExternal(KEY_PAGE);
      case 'reset-spot': settings.spot = null; return perch.resetSpot();
      case 'reset': {
        const { tellKeys, clipKeys } = settings.prefs;
        settings.resetPrefs();
        const now = settings.prefs;
        if (now.tellKeys !== tellKeys || now.clipKeys !== clipKeys) registerKeys();
        perch.resetSpot();
        return follow(now);
      }
    }
  }

  function toggleMute() {
    changePrefs({ voice: !settings.prefs.voice });
    updateTray();
  }

  function changePrefs(change: Partial<Prefs>) {
    const before = settings.prefs;
    const next = cleanPrefs(change, before);
    for (const key of ['tellKeys', 'clipKeys'] as const) {
      if (next[key] === before[key]) continue;
      const other = key === 'tellKeys' ? before.clipKeys : before.tellKeys;
      if (next[key] === other || globalShortcut.isRegistered(next[key]) || !globalShortcut.register(next[key], KEY_ACTIONS[key])) {
        problem = { about: key, text: `${keysLabel(next[key], mac)} is already used by something else. Try another.` };
        return;
      }
      globalShortcut.unregister(before[key]);
    }
    if (next.replay !== before.replay) void turnReplay(next.replay, false);
    settings.change(next);
    follow(next, next.size !== before.size);
  }

  /** Makes everything on screen match the settings. */
  function follow(_prefs: Prefs, pose = false) {
    perch.look(look(), pose);
    settle();
  }

  const KEY_ACTIONS = { tellKeys: () => summon(), clipKeys: () => { if (!video.pinIfCapturing()) void saveClip(); } };
  function registerKeys() {
    globalShortcut.unregisterAll();
    for (const key of ['tellKeys', 'clipKeys'] as const) {
      if (!globalShortcut.register(settings.prefs[key], KEY_ACTIONS[key])) console.warn(`Chirp: ${settings.prefs[key]} is taken by another app. Choose other keys in the settings.`);
    }
  }

  const NOT_A_KEY = "That doesn't look like a key. Copy it again from the Sarvam dashboard.";
  function saveKey(key: string): boolean {
    if (!key || /\s/.test(key)) return false;
    settings.key = key;
    settings.sample = false;
    watch();
    return true;
  }

  async function prepareMemory(path: string, generation: number) {
    memoryBusy = true;
    memoryProblem = null;
    try {
      const location = await locate(path);
      if (generation !== watchGeneration) return;
      if (memoryProject?.folder === path && memoryProject.location.root === location.root && memoryProject.location.scope === location.scope) {
        restartMemory();
        return;
      }
      const aliases = await Promise.all(settings.knownFolders().filter((alias) => alias !== path).map(async (alias) => {
        const found = await realpath(alias).catch(() => null);
        return found === join(location.root, location.scope) ? alias : null;
      }));
      if (generation !== watchGeneration) return;
      const store = (memoryStore ??= new MemoryStore(join(data, 'project-memory.sqlite')));
      const id = store.project(location);
      store.expireDispatches(id);
      const files = [path, ...aliases.flatMap((alias) => alias ?? [])].map((alias) => Diary.fileFor(data, alias));
      const sqliteDiary = new MemoryDiary(store, id, join(data, 'diary-posters'), files, () => memoryWorker?.wake());
      for (const [index, file] of files.entries()) sqliteDiary.import(file, index === 0 ? diary.all() : new Diary(file).all());
      diary = sqliteDiary;
      memoryProject = { id, location, folder: path };
      video.sync();
      restartMemory();
    } catch {
      if (generation === watchGeneration) memoryProblem = 'Project memory is unavailable. Check the project folder and local storage.';
    } finally {
      if (generation === watchGeneration) {
        memoryBusy = false;
        settingsWindow.refresh();
      }
    }
  }

  async function changeMemory(path: string, enabled: boolean) {
    const store = memoryStore;
    const project = memoryProject;
    if (mock() || !store || !project || path !== project.folder || memoryBusy || (enabled && !apiKey())) return;
    const generation = watchGeneration;
    memoryBusy = true;
    memoryProblem = null;
    settingsWindow.refresh();
    try {
      if (enabled) {
        const old = store.state(project.id).baseline;
        const first = await snapshot(project.location);
        if (generation !== watchGeneration || project !== memoryProject) return;
        if (old) store.resume(project.id, frontier(first));
        else store.enable(project.id, { head: first.head, roots: frontier(first) });
      } else {
        memoryWorker?.stop();
        store.disable(project.id);
        video.pause();
      }
      restartMemory();
    } catch {
      memoryProblem = 'Chirp could not change project memory. Check that the folder and local storage are available.';
    } finally {
      if (generation === watchGeneration) {
        memoryBusy = false;
        settingsWindow.refresh();
      }
    }
  }

  function restartMemory() {
    memoryWorker?.stop();
    memoryWorker = null;
    const project = memoryProject;
    const store = memoryStore;
    const key = apiKey();
    if (!project || !store || !key || mock() || settings.paused || !store.state(project.id).enabled) return;
    const client = new SarvamClient(key);
    const worker: MemoryWorker = new MemoryWorker({
      store, project: project.id, location: project.location, client,
      language: () => settings.language, changed: () => { settingsWindow.refresh(); video.linkCheckpoints(); },
      question: (q, signal) => presentMemoryQuestion(q, store, project, worker, client, signal),
    });
    memoryWorker = worker;
    worker.wake();
  }

  async function presentMemoryQuestion(q: MemoryQuestion, store: MemoryStore, project: NonNullable<typeof memoryProject>,
    worker: MemoryWorker, client: SarvamClient, signal: AbortSignal) {
    if (judge || worker !== memoryWorker || !controller.canInterrupt) return;
    const timing = settings.storeFor(project.folder);
    const previous = timing.get();
    const at = Date.now();
    const cooldown = PACE[settings.prefs.often].question * 60_000;
    if ([previous.lastQuestionAt, previous.lastNudgeAt].some((last) => last !== null && Math.abs(at - last) < cooldown)) return;
    timing.set({ ...previous, lastQuestionAt: at, lastNudgeAt: at });
    const speech = settings.prefs.voice
      ? await client.tts(q.text, settings.language === 'hinglish' ? 'hi-IN' : 'en-IN', undefined, signal).catch(() => null)
      : null;
    if (judge || worker !== memoryWorker || !controller.canInterrupt || !store.questionShown(project.id, q.id)) return;
    controller.onQuestion({
      moment: { kind: 'logged' }, line: q.text, speech, ...(speech ? {} : { standIn: standInFor(q.text, settings.language) }),
      memory: { id: q.id, commit: q.commit, skip: () => store.questionSkipped(project.id, q.id) },
    });
  }

  /** (Re)starts the watcher from the current settings. */
  function watch() {
    const generation = ++watchGeneration;
    memoryWorker?.stop();
    memoryWorker = null;
    nudger?.stop();
    nudger?.removeAllListeners();
    nudger = null;
    lastProblem = null;
    const folder = settings.folder;
    if (diaryFolder !== folder) {
      if (controller.state.view === 'ask') controller.hide();
      diaryFolder = folder;
      diary = new Diary(folder ? Diary.fileFor(data, folder) : null);
      memoryProject = null;
      video.sync();
      memoryBusy = false;
      memoryProblem = null;
    }
    if (settings.paused) video.pause();
    if (folder && !forcedMock) void prepareMemory(folder, generation);
    if (folder && isSetUp()) {
      nudger = new Nudger({ repoPath: folder, brain, language: () => settings.language, store: settings.storeFor(folder), moments: () => diary.waiting().length,
        checkpoint: () => { video.markCommit(() => headHash(folder)); memoryWorker?.wake(); },
        semanticQuestions: () => memoryWorker !== null,
        voice: () => settings.prefs.voice, pushy: () => settings.prefs.pushy,
        // Sample text costs nothing, so there every commit can count.
        pace: () => { const p = PACE[settings.prefs.often]; const m = noCooldown || mock() ? 0 : 60_000; return { question: p.question * m, nudge: p.nudge * m }; },
        ...(noCooldown || mock() ? { settleMs: 3000 } : {}) });
      nudger.on('question', (q) => {
        lastProblem = null;
        updateTray();
        void ask(q);
      });
      nudger.on('glimpse', () => studio.hold());
      nudger.on('moment', (moment) => void candid(moment).then((clip) => {
        if (generation === watchGeneration) controller.shelve({ moment, clip });
        else if (clip) binClip(clip);
      }));
      nudger.on('nudge', (n) => {
        nudged = true;
        lastProblem = null;
        updateTray();
        // Taken before the penguin appears, while the user's work is still in front.
        void (settings.screenshots ? camera.screen() : Promise.resolve(null)).then((shot) => {
          if (generation === watchGeneration && !judge) controller.onNudge(n, shot);
        });
      });
      nudger.on('problem', (e) => {
        lastProblem = e;
        console.error('Chirp:', e instanceof SarvamError ? e.friendly : e.message);
        updateTray();
      });
      // Paused still answers "Nudge me now"; it only stops watching.
      if (!settings.paused) void nudger.start();
    }
    updateTray();
  }

  /** Chirp's fixed lines, so that each is made only once. */
  const clips = new Map<string, Speech>();
  /** Reads out what is already on the screen, so that the user never waits for the voice. */
  async function aloud(line: Line) {
    if (!settings.prefs.voice) return;
    const { state } = controller;
    const spoken = language();
    const key = `${spoken} ${line.spoken}`;
    let speech = clips.get(key) ?? null;
    if (!speech && !mock() && !judge) {
      speech = await Promise.resolve().then(() => brain().speak(line, spoken)).catch(() => null);
      if (speech) clips.set(key, speech);
    }
    // The user has moved on, or is already answering.
    if (controller.state === state) perch.say({ line: line.text, speech, standIn: standInFor(line.spoken, spoken) });
  }

  // ---- the demo ----
  const demoHome = () => {
    if (!judge) return null;
    judge.leave();
    settle();
    return { view: 'demo' as const, ...judge.view() };
  };

  function startDemo(language?: Language) {
    if (!judge) {
      show?.stop();
      controller.hide(); // puts away what was open while the diary is still the real one
      judge = new JudgeDemo(settings.language, settings.suffix);
    }
    if (language) judge.language = language;
    controller.hide();
  }

  /** The caller shows what comes next. */
  function endDemo() {
    if (!judge) return;
    judge = null;
    settle();
    controller.hide();
  }

  function playDemo() {
    const next = judge?.play();
    if (!next) return;
    if ('question' in next) controller.onQuestion(next.question);
    else controller.onNudge(next.nudge, samplePicture());
  }

  /** The user came to tell something: ask, or hand the keyboard to the bubble that is already there. */
  function summon() {
    if (controller.state.view !== 'hidden') perch.focus();
    else if (!isSetUp()) controller.showSetup();
    else if (show) show.tell();
    else void tell();
  }

  async function tell() {
    const selected = folder();
    const moment: Moment = { kind: 'logged' };
    const line = await brain().ask(moment, '', settings.language);
    if (selected !== folder()) return;
    if (controller.onQuestion({ moment, line: line.text, speech: null })) void aloud(line);
  }

  /** Chosen in the dialog or dropped on the penguin. */
  async function giveFolder(dropped: string) {
    if (reel.owns(dropped)) return; // its own clip, dragged out and let go too early
    endDemo();
    // Any file in the project will do.
    const path = await stat(dropped).then((s) => (s.isDirectory() ? dropped : dirname(dropped)), () => dropped);
    if (show) {
      pretendFolder = path;
      settle();
      controller.showSetup();
      show.moveIn(!settings.replay);
      return;
    }
    if (!(await gitAvailable())) return controller.showSetup("I can't find Git on this computer. Install it from git-scm.com, then give me the folder again.", true);
    if (!(await isRepo(path))) return controller.showSetup(`There is no Git in ${basename(path) || path}. Give me the folder your commits are in.`, true);
    settings.folder = path;
    watch();
    settle();
    controller.showSetup();
  }

  let picking = false;
  async function pickFolder() {
    if (picking) return;
    picking = true;
    try {
      const options: Electron.OpenDialogOptions = {
        title: 'Choose your project folder', buttonLabel: 'Watch this folder', properties: ['openDirectory'],
        ...(settings.folder ? { defaultPath: settings.folder } : {}),
      };
      // On its own: as a sheet it would hang off a see-through window.
      if (mac) app.focus({ steal: true });
      const { filePaths } = await dialog.showOpenDialog(options);
      if (filePaths[0]) await giveFolder(filePaths[0]);
    } finally {
      picking = false;
    }
  }

  const fromUs = (e: Electron.IpcMainEvent) => e.senderFrame !== null && e.senderFrame === perch.win.webContents.mainFrame;
  ipcMain.on('chirp:ready', (e) => { if (fromUs(e)) perch.sync(); });
  ipcMain.on('chirp:interactive', (e, on: unknown) => { if (fromUs(e)) perch.setInteractive(on === true); });
  // macOS asks the first time; elsewhere the system has no say.
  ipcMain.handle('chirp:microphone', async () => process.platform !== 'darwin' || systemPreferences.askForMediaAccess('microphone'));
  ipcMain.on('chirp:frost', (e, at: unknown) => { if (fromUs(e)) perch.frost(parseRect(at)); });
  ipcMain.on('chirp:drag', (e, dx: unknown) => { if (fromUs(e)) perch.drag(parseDrag(dx)); });
  ipcMain.on('chirp:action', (e, raw: unknown) => {
    const action = fromUs(e) ? parseAction(raw) : null;
    if (!action) return;
    if (action.type === 'pick-folder') void pickFolder();
    else if (action.type === 'drop-folder') void giveFolder(action.path);
    else if (action.type === 'sample-folder') { if (show) void giveFolder('tidepool'); }
    else if (action.type === 'wake') summon();
    else if (action.type === 'typing') perch.focus();
    else if (action.type === 'replay-on') void turnReplay(true);
    else if (action.type === 'replay-pause') {
      if (!Studio.allowed()) return controller.showReplay('blocked');
      replayPaused = !replayPaused;
      watchScreen();
    } else if (action.type === 'open-privacy') void shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture');
    else if (action.type === 'clip-show') { if (reel.owns(action.file)) shell.showItemInFolder(action.file); }
    else if (action.type === 'clip-drag') { if (reel.owns(action.file)) e.sender.startDrag({ file: action.file, icon: nativeImage.createFromPath(join(__dirname, 'renderer', 'assets', 'clip.png')) }); }
    else if (action.type === 'save-key') {
      controller.showSetup(saveKey(action.key) ? undefined : NOT_A_KEY);
    } else if (action.type === 'sample-mode') {
      settings.sample = true;
      watch();
      controller.showSetup();
    } else if (action.type === 'get-key') void shell.openExternal(KEY_PAGE);
    else if (action.type === 'open-settings') settingsWindow.open();
    else if (action.type === 'mute') toggleMute();
    else if (action.type === 'demo') startDemo(action.language);
    else if (action.type === 'demo-stage') {
      if (!judge) return;
      const stage = judge.enter(action.id);
      settle();
      controller.showDemo({ view: 'demo-stage', stage });
    } else if (action.type === 'demo-play') playDemo();
    else if (action.type === 'demo-end') {
      endDemo();
      settings.toured = true;
      if (!isSetUp()) controller.showSetup();
    } else if (action.type === 'tour-start') controller.showTour('tour');
    else if (action.type === 'tour-end') {
      settings.toured = true;
      if (isSetUp()) controller.hide(); else controller.showSetup();
    } else controller.handle(action);
  });

  registerKeys();
  app.on('second-instance', summon);

  let quitting = false;
  app.on('before-quit', () => { quitting = true; });
  app.on('will-quit', () => {
    ++watchGeneration;
    memoryWorker?.stop();
    video.close();
    memoryStore?.close();
    globalShortcut.unregisterAll(); nudger?.stop(); show?.stop(); badge.off(); studio.close();
  });
  perch.win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault(); // Alt+F4 puts the penguin away; Quit is in the tray menu.
    controller.hide();
  });

  if (show) {
    updateTray();
    settle(); // takes the icon off a folder that a crash left behind
    if (fixture) await video.open(await openSampleSource('full_project'));
    else if (demo) void controller.writePost();
    else if (settings.toured) controller.showSetup();
    else controller.showTour('welcome');
    return;
  }
  settle();
  watch();
  if (process.argv.includes('--judge')) startDemo();
  else if (!settings.toured && !isSetUp()) controller.showTour('welcome');
  else if (!isSetUp()) controller.showSetup();
}

if (demo && !process.argv.some((arg) => arg === '--user-data-dir' || arg.startsWith('--user-data-dir='))) {
  const profile = join(app.getPath('appData'), 'Chirp Demo');
  mkdirSync(profile, { recursive: true });
  app.setPath('userData', profile);
}

// Chirp looks the same day and night.
nativeTheme.themeSource = 'dark';

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setAppUserModelId('dev.chirp.app');
  if (process.platform === 'darwin') app.dock?.hide();
  else Menu.setApplicationMenu(null);
  app.on('window-all-closed', () => { /* Lives in the tray until Quit. */ });
  void app.whenReady().then(start).catch((error: unknown) => {
    dialog.showErrorBox('Chirp could not start', error instanceof Error ? error.message : 'Check the project and try again.');
    app.quit();
  });
}
