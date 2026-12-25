import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { git } from '../watch/git';

/** What Chirp changed on a folder, kept in the settings so that it can be undone even after a crash. */
export interface BadgeRecord {
  folder: string;
  /** The Git exclude file our line went into. */
  exclude: string | null;
  /** The folder had an icon of its own, and this is the copy of it. */
  backup: string | null;
}

/** Finder keeps a folder's own icon in a hidden file with this name. */
const ICON_FILE = 'Icon\r';
/** A bare carriage return at the end of a line would be dropped; inside brackets it counts. */
const LINES = '# Finder icon while Chirp watches this folder\nIcon[\r]\n';

/** Runs AppKit inside osascript itself, so it controls no other app and needs no automation permission. */
const SCRIPT = `ObjC.import('AppKit');
function run([folder, picture]) {
  const image = picture ? $.NSImage.alloc.initWithContentsOfFile(picture) : $();
  if (!$.NSWorkspace.sharedWorkspace.setIconForFileOptions(image, folder, 0)) throw new Error('refused');
}`;
const setIcon = (folder: string, picture?: string) => ['-l', 'JavaScript', '-e', SCRIPT, folder, ...(picture ? [picture] : [])];
const OSASCRIPT = '/usr/bin/osascript';

/** Hides the icon file from Git in this clone only. Returns the file it changed, or null if there was nothing to do. */
export async function hideFromGit(folder: string): Promise<string | null> {
  const { code, stdout } = await git(folder, ['rev-parse', '--git-path', 'info/exclude']);
  if (code !== 0 || !stdout.trim()) return null; // not a repository
  const file = resolve(folder, stdout.trim());
  const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
  if (text.includes(LINES)) return file;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text + (text && !text.endsWith('\n') ? '\n' : '') + LINES);
  return file;
}

export function showToGit(file: string) {
  if (!existsSync(file)) return;
  const text = readFileSync(file, 'utf8');
  if (text.includes(LINES)) writeFileSync(file, text.replace(LINES, ''));
}

/** Gives the watched folder Chirp's icon in Finder, and puts back what was there. macOS only. */
export class Badge {
  private wanted: string | null = null;

  constructor(
    private readonly store: { get(): BadgeRecord | null; set(r: BadgeRecord | null): void },
    /** A real file: osascript cannot look inside the app's archive. */
    private readonly picture: string,
    private readonly backups: string,
  ) {}

  /** Null, or a name without a path, takes the icon off. Never throws: this is decoration. */
  async on(folder: string | null) {
    if (process.platform !== 'darwin') return;
    const target = folder && isAbsolute(folder) && statSync(folder, { throwIfNoEntry: false })?.isDirectory() ? folder : null;
    this.wanted = target;
    const now = this.store.get();
    if (now?.folder !== target) this.off();
    // A record that is still there could not be undone; adding another would lose it.
    if (!target || this.store.get()) return;
    try {
      const own = join(target, ICON_FILE);
      const record: BadgeRecord = { folder: target, exclude: null, backup: null };
      if (existsSync(own)) {
        mkdirSync(this.backups, { recursive: true });
        record.backup = join(this.backups, `icon-${Date.now()}`);
        execFileSync('/bin/cp', ['-p', own, record.backup]);
      } else {
        record.exclude = await hideFromGit(target);
      }
      if (this.wanted !== target) {
        if (record.exclude) showToGit(record.exclude);
        return;
      }
      this.store.set(record);
      await new Promise<void>((done, fail) => execFile(OSASCRIPT, setIcon(target, this.picture), { timeout: 60_000 }, (e) => (e ? fail(e) : done())));
      // Chirp moved on while the icon was being drawn.
      if (this.wanted !== target) this.off();
    } catch (e) {
      console.error('Chirp could not give the folder its icon:', (e as Error).message);
      this.off();
    }
  }

  /** Synchronous, so that it finishes while the app is quitting. */
  off() {
    const was = this.store.get();
    if (!was) return;
    try {
      if (existsSync(was.folder)) {
        if (was.backup) execFileSync('/bin/cp', ['-p', was.backup, join(was.folder, ICON_FILE)]);
        else if (existsSync(join(was.folder, ICON_FILE))) execFileSync(OSASCRIPT, setIcon(was.folder), { timeout: 5000, stdio: 'pipe' });
      }
      if (was.exclude) showToGit(was.exclude);
      this.store.set(null);
    } catch (e) {
      console.error('Chirp could not take its icon off the folder yet:', (e as Error).message); // tried again at the next start
    }
  }
}
