import { app, clipboard, dialog, globalShortcut, ipcMain, Menu, nativeImage, protocol, safeStorage, shell, systemPreferences } from 'electron';
import { createReadStream, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdir, readFile, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { Readable } from 'node:stream';
import { MockBrain, SarvamBrain } from '../core/brain';
import { loadApiKey } from '../core/config';
import { redactContext } from '../core/redact';
import { SarvamClient, SarvamError } from '../core/sarvam';
import { plan } from '../core/story';
import type { Brain, Clip, Moment } from '../shared/types';
import { collectContext, gitAvailable, isRepo } from '../watch/git';
import { Nudger } from '../watch/nudger';
import { parseAction, parseDrag } from './actions';
import { Badge } from './badge';
import { isAllowedUrl } from './compose';
import { Controller, type Question } from './controller';
import { Diary } from './diary';
import { readDockWidth } from './dock';
import { Settings, type KeyVault } from './settings';
import { ChirpTray } from './tray';
import { Camera } from './picture';
import { isSample, Preview } from './preview';
import { piece, Reel } from './reel';
import { Studio } from './studio';
import { PerchWindow } from './window';

/** Shows the character on its own with made-up content: no key, folder or commits. The packaged preview sets this in its package.json. */
const preview = process.argv.includes('--preview') || JSON.parse(readFileSync(join(app.getAppPath(), 'package.json'), 'utf8')).preview === true;
const mock = preview || process.argv.includes('--mock');
/** Filming aid: every commit can nudge, instead of one nudge per couple of hours. */
const noCooldown = mock || process.argv.includes('--no-cooldown');
const REPLAY_KEYS = 'CommandOrControl+Alt+R';
/** Past this many, only the user adds clips. */
const MANY_CLIPS = 60;

/** Something to tell the user as it is. */
class Plain extends Error {}

protocol.registerSchemesAsPrivileged([{ scheme: 'chirp-clip', privileges: { standard: true, secure: true, stream: true } }]);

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
  const settings = new Settings(join(app.getPath('userData'), 'settings.json'), vault());
  const envKey = mock ? null : loadApiKey([app.getAppPath(), process.cwd()]);
  const apiKey = () => settings.key ?? envKey;

  let cached: { key: string | null; brain: Brain } | null = null;
  const brain = (): Brain => {
    const key = mock ? null : apiKey();
    if (!cached || cached.key !== key) {
      if (!mock && !key) throw new Error('No Sarvam key yet');
      cached = { key, brain: show ? show.brain(settings.suffix) : key ? new SarvamBrain(new SarvamClient(key), { suffix: settings.suffix }) : new MockBrain({ suffix: settings.suffix }) };
    }
    return cached.brain;
  };

  /** The preview only borrows a folder's name, so it is kept apart from the real setting. */
  let pretendFolder: string | null = null;
  const folder = () => (preview ? pretendFolder : settings.folder);
  const setup = () => ({ hasKey: mock || !!apiKey(), folder: folder(), ...(preview ? { pretend: true } : {}), ...(settings.replay ? {} : { offerReplay: true }) });
  const isSetUp = () => { const s = setup(); return s.hasKey && !!s.folder; };

  const show = preview ? new Preview({
    language: () => settings.language,
    waiting: () => diary.waiting().length,
    nudge: (n) => controller.onNudge(n, samplePicture()),
    question: (q) => void ask(q),
    asleep: () => { if (controller.state.view === 'setup') controller.hide(); },
  }) : null;
  const samplePicture = () => camera.file(join(__dirname, 'renderer', 'assets', 'sample.png'));
  let diary = new Diary();

  const perch = new PerchWindow(settings.spot, await readDockWidth(), (spot) => { settings.spot = spot; });
  const data = app.getPath('userData');
  mkdirSync(data, { recursive: true });
  const folderPicture = join(data, 'folder.png');
  writeFileSync(folderPicture, readFileSync(join(__dirname, 'renderer', 'assets', 'folder.png')));
  const badge = new Badge({ get: () => settings.badge, set: (r) => { settings.badge = r; } }, folderPicture, join(data, 'icons'));

  const reel = new Reel(process.env.CHIRP_CLIPS ?? join(app.getPath('videos'), 'Chirp'));
  const project = () => basename(folder() ?? '') || 'project';
  let replayPaused = false;
  const showDot = (saved = false) => perch.replay(!settings.replay || !folder() ? 'off' : saved ? 'saved' : studio.keeping ? 'on' : 'paused');
  const studio = new Studio(() => showDot());
  const watchScreen = () => {
    studio.keep(settings.replay && !replayPaused && !settings.paused && !!folder());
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
    if (moment.kind === 'logged' || diary.all().filter((e) => e.clip).length >= MANY_CLIPS) return null;
    return capture(basename(moment.file), moment.kind === 'results');
  };
  /** Every question comes with what was on the screen, if that is being kept. */
  async function ask(q: Question) {
    const asked = { ...q, clip: q.clip ?? (await candid(q.moment)) };
    if (!controller.onQuestion(asked)) controller.shelve(asked);
  }

  /** From the shortcut: something just happened. */
  let saving = false;
  async function saveClip() {
    if (!folder()) return controller.showSetup();
    if (!settings.replay) return controller.showReplay('offer');
    if (!Studio.allowed()) return controller.showReplay('blocked');
    if (saving) return;
    saving = true;
    const clip = await capture('').finally(() => { saving = false; });
    if (!clip) return controller.showError(new Plain(replayPaused || settings.paused ? 'The replay is paused, so there was nothing to save. Click the dot on my folder to start it again.' : "I couldn't save that one. The replay may only just have started."));
    const line = settings.language === 'english' ? 'Got it on film! What just happened?' : 'Clip mil gayi! Abhi kya hua?';
    void ask({ moment: { kind: 'logged' }, line, speech: null, clip });
  }

  async function turnReplay(on: boolean) {
    settings.replay = on;
    replayPaused = false;
    if (on && !Studio.allowed()) await Studio.askPermission();
    watchScreen();
    updateTray();
    if (on) controller.showReplay(Studio.allowed() ? 'on' : 'blocked');
  }

  async function film(progress: (part: number) => void) {
    const there = await Promise.all(diary.all().map((e) => reel.exists(e.clip)));
    const story = plan(diary.all().filter((_, i) => there[i]), project());
    if (!story) throw new Plain(settings.replay ? `No clips yet. Press ${process.platform === 'darwin' ? 'Cmd+Option+R' : 'Ctrl+Alt+R'} when something happens, and I'll keep the last 30 seconds.` : 'No clips yet. Turn on the instant replay first, from my menu.');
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
    perch.nest(f && (basename(f) || f), settings.nap);
    void badge.on(settings.paused ? null : f);
    watchScreen();
  };
  const camera = new Camera(perch.win);
  let nudger: Nudger | null = null;
  let lastProblem: Error | null = null;
  let nudged = false;

  const controller = new Controller({
    push: (s) => { perch.push(s); if (s.view === 'hidden' && isSetUp()) show?.dismissed(); },
    brain,
    redact: redactContext,
    friendly,
    isKeyProblem: (e) => e instanceof SarvamError && (e.status === 401 || e.status === 403),
    setup,
    binClip: (clip) => { if (reel.owns(clip.file)) void shell.trashItem(clip.file).catch(() => {}); },
    film,
    copy: (text) => clipboard.writeText(text),
    openExternal: async (url) => {
      if (!isAllowedUrl(url)) throw new Error('Refused to open an unexpected address');
      await shell.openExternal(url);
    },
    copyPicture: (p) => camera.copy(p),
    listWindows: () => camera.windows(),
    takeWindow: (id) => camera.window(id),
    language: () => settings.language,
    diary: () => diary,
    recentWork: async () => {
      if (show) return show.recentWork();
      const path = settings.folder!;
      const since = settings.storeFor(path).get().lastPostHash;
      const ctx = await collectContext(path, { trigger: 'forced', since });
      return ctx.commits.length ? ctx : collectContext(path, { trigger: 'forced' });
    },
    postPicture: () => (show ? samplePicture() : null),
    names: (m) => [basename(folder() ?? ''), ...('file' in m ? [basename(m.file)] : [])],
    posted: () => { show?.posted(); void nudger?.posted(); },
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
    nudge: () => (show ? show.next() : void controller.force()),
    writePost: () => (isSetUp() ? void controller.writePost() : controller.showSetup()),
    openDiary: () => controller.showDiary(),
    pickFolder: () => void pickFolder(),
    editKey: () => controller.showSetup(),
    togglePause: () => { settings.paused = !settings.paused; settle(); watch(); },
    setLanguage: (language) => { settings.language = language; updateTray(); },
    toggleReplay: () => void turnReplay(!settings.replay),
    saveClip: () => void saveClip(),
    makeShort: () => void controller.makeShort(),
    openClips: () => void mkdir(reel.folder(project()), { recursive: true }).then(() => shell.openPath(reel.folder(project()))),
    toggleNap: () => { settings.nap = !settings.nap; settle(); updateTray(); },
    startOver: () => { show?.stop(); pretendFolder = null; diary = new Diary(); settle(); controller.showSetup(); },
    toggleScreenshots: () => { settings.screenshots = !settings.screenshots; updateTray(); },
  });
  const updateTray = () => show ? tray.preview(settings.language, settings.nap, settings.replay) :
    tray.update({ folder: settings.folder, paused: settings.paused, language: settings.language, screenshots: settings.screenshots, nap: settings.nap, replay: settings.replay, problem: lastProblem && friendly(lastProblem) });

  /** (Re)starts the watcher from the current settings. */
  function watch() {
    nudger?.stop();
    nudger?.removeAllListeners();
    nudger = null;
    lastProblem = null;
    const folder = settings.folder;
    if (folder) diary = new Diary(Diary.fileFor(data, folder));
    if (folder && isSetUp()) {
      nudger = new Nudger({ repoPath: folder, brain, language: () => settings.language, store: settings.storeFor(folder), moments: () => diary.waiting().length, ...(noCooldown ? { cooldownMs: 0, questionCooldownMs: 0, settleMs: 3000 } : {}) });
      nudger.on('question', (q) => {
        lastProblem = null;
        updateTray();
        void ask(q);
      });
      nudger.on('glimpse', () => studio.hold());
      nudger.on('moment', (moment) => void candid(moment).then((clip) => controller.shelve({ moment, clip })));
      nudger.on('nudge', (n) => {
        nudged = true;
        lastProblem = null;
        updateTray();
        // Taken before the penguin appears, while the user's work is still in front.
        void (settings.screenshots ? camera.screen() : Promise.resolve(null)).then((shot) => controller.onNudge(n, shot));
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

  /** The user came to tell something: ask, or hand the keyboard to the bubble that is already there. */
  function summon() {
    if (controller.state.view !== 'hidden') perch.focus();
    else if (!isSetUp()) controller.showSetup();
    else if (show) show.tell();
    else void tell();
  }

  /** Silent, because the user is about to speak. */
  async function tell() {
    const moment: Moment = { kind: 'logged' };
    const { text } = await brain().ask(moment, '', settings.language);
    controller.onQuestion({ moment, line: text, speech: null });
  }

  /** Chosen in the dialog or dropped on the penguin. */
  async function giveFolder(path: string) {
    if (show) {
      pretendFolder = path;
      settle();
      controller.showSetup();
      show.moveIn(!settings.replay);
      return;
    }
    if (!(await stat(path).then((s) => s.isDirectory(), () => false))) return controller.showSetup("That's a file. Give me the folder your project is in.");
    if (!(await gitAvailable())) return controller.showSetup("I can't find Git on this computer. Install it from git-scm.com, then choose the folder again.");
    if (!(await isRepo(path))) return controller.showSetup("That folder isn't a Git repository. Choose the one your project's commits are in.");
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
      const inSetup = controller.state.view === 'setup';
      const { filePaths } = await (inSetup ? dialog.showOpenDialog(perch.win, options) : dialog.showOpenDialog(options));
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
      if (!action.key || /\s/.test(action.key)) return controller.showSetup("That doesn't look like a key. Copy it again from the Sarvam dashboard.");
      settings.key = action.key;
      watch();
      controller.showSetup();
    } else controller.handle(action);
  });

  if (!globalShortcut.register('CommandOrControl+Shift+Y', summon)) {
    console.warn('Chirp: Ctrl+Shift+Y is taken by another app; use the tray icon instead.');
  }
  if (!globalShortcut.register(REPLAY_KEYS, () => void saveClip())) {
    console.warn('Chirp: the shortcut for saving a clip is taken by another app; use the tray menu instead.');
  }
  app.on('second-instance', summon);

  let quitting = false;
  app.on('before-quit', () => { quitting = true; });
  app.on('will-quit', () => { globalShortcut.unregisterAll(); nudger?.stop(); show?.stop(); badge.off(); studio.close(); });
  perch.win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault(); // Alt+F4 puts the penguin away; Quit is in the tray menu.
    controller.hide();
  });

  if (show) {
    updateTray();
    settle(); // takes the icon off a folder that a crash left behind
    controller.showSetup();
    return;
  }
  settle();
  watch();
  if (!isSetUp()) controller.showSetup();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setAppUserModelId('dev.chirp.app');
  if (process.platform === 'darwin') app.dock?.hide();
  else Menu.setApplicationMenu(null);
  app.on('window-all-closed', () => { /* Lives in the tray until Quit. */ });
  void app.whenReady().then(start);
}
