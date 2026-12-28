import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { cleanPrefs, DEFAULTS, type Prefs } from '../shared/prefs';
import type { Language } from '../shared/types';
import type { BadgeRecord } from './badge';
import { EMPTY_STORE, type NudgeStore } from '../watch/nudger';

/** The part of Electron's safeStorage we use; null when the system cannot encrypt. */
export interface KeyVault {
  encrypt(plain: string): string;
  decrypt(cipher: string): string;
}

interface Data extends Prefs {
  folder: string | null;
  paused: boolean;
  /** The tour was taken or turned down. */
  toured: boolean;
  /** Running without a key, because the user chose to. */
  sample: boolean;
  spot: number | null;
  badge: BadgeRecord | null;
  encryptedKey: string | null;
  stores: Record<string, NudgeStore>;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function parse(raw: unknown): Data {
  const o = isObj(raw) ? raw : {};
  const stores: Data['stores'] = {};
  if (isObj(o.stores)) for (const [k, v] of Object.entries(o.stores)) if (isObj(v)) {
    stores[k] = {
      lastNudgeAt: typeof v.lastNudgeAt === 'number' ? v.lastNudgeAt : null,
      lastSeenHash: typeof v.lastSeenHash === 'string' ? v.lastSeenHash : null,
      lastPostHash: typeof v.lastPostHash === 'string' ? v.lastPostHash : null,
      asked: typeof v.asked === 'number' && v.asked >= 0 ? Math.floor(v.asked) : 0,
      lastQuestionAt: typeof v.lastQuestionAt === 'number' ? v.lastQuestionAt : null,
    };
  }
  return {
    ...cleanPrefs(o),
    folder: typeof o.folder === 'string' && o.folder ? o.folder : null,
    paused: o.paused === true,
    toured: o.toured === true,
    sample: o.sample === true,
    spot: typeof o.spot === 'number' && o.spot >= 0 && o.spot <= 1 ? o.spot : null,
    badge: isObj(o.badge) && typeof o.badge.folder === 'string'
      ? { folder: o.badge.folder, exclude: typeof o.badge.exclude === 'string' ? o.badge.exclude : null, backup: typeof o.badge.backup === 'string' ? o.badge.backup : null }
      : null,
    encryptedKey: typeof o.encryptedKey === 'string' ? o.encryptedKey : null,
    stores,
  };
}

export class Settings {
  private data: Data;
  private memoryKey: string | null = null;

  constructor(private readonly file: string, private readonly vault: KeyVault | null) {
    let raw: unknown = null;
    try {
      raw = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      // First run, or a damaged file: start from defaults.
    }
    this.data = parse(raw);
  }

  get prefs(): Prefs { return cleanPrefs(this.data); }
  /** Anything out of range is left as it was. */
  change(prefs: Partial<Prefs>) { Object.assign(this.data, cleanPrefs(prefs, this.prefs)); this.save(); }
  resetPrefs() { Object.assign(this.data, DEFAULTS); this.data.spot = null; this.save(); }

  get toured() { return this.data.toured; }
  set toured(v: boolean) { this.data.toured = v; this.save(); }

  get sample() { return this.data.sample; }
  set sample(v: boolean) { this.data.sample = v; this.save(); }

  get folder() { return this.data.folder; }
  set folder(v: string | null) { this.data.folder = v; this.save(); }

  get paused() { return this.data.paused; }
  set paused(v: boolean) { this.data.paused = v; this.save(); }

  get language() { return this.data.language; }
  set language(v: Language) { this.data.language = v; this.save(); }

  /** Whether to take a screenshot when the penguin comes up. */
  get screenshots() { return this.data.screenshots; }
  set screenshots(v: boolean) { this.data.screenshots = v; this.save(); }

  /** Whether the penguin stays in view, asleep, between nudges. */
  get nap() { return this.data.nap; }
  set nap(v: boolean) { this.data.nap = v; this.save(); }

  /** Whether to keep the last half minute of the screen. Off until the user asks for it. */
  get replay() { return this.data.replay; }
  set replay(v: boolean) { this.data.replay = v; this.save(); }

  /** Where the user dragged the penguin to, from 0 (left) to 1 (right). */
  get spot() { return this.data.spot; }
  set spot(v: number | null) { this.data.spot = v; this.save(); }

  /** The folder that wears Chirp's icon right now. */
  get badge() { return this.data.badge; }
  set badge(v: BadgeRecord | null) { this.data.badge = v; this.save(); }

  get suffix() { return this.data.suffix; }

  /** The key the user pasted, or null. Without a vault it lasts until the app quits. */
  get key(): string | null {
    if (this.memoryKey) return this.memoryKey;
    if (!this.data.encryptedKey || !this.vault) return null;
    try {
      return (this.memoryKey = this.vault.decrypt(this.data.encryptedKey) || null);
    } catch {
      return null; // Encrypted by another Windows account or machine.
    }
  }

  set key(v: string | null) {
    this.memoryKey = v;
    this.data.encryptedKey = null;
    if (v && this.vault) {
      try {
        this.data.encryptedKey = this.vault.encrypt(v);
      } catch {
        // Memory only.
      }
    }
    this.save();
  }

  /** What the watcher remembers about one folder. */
  knownFolders() { return Object.keys(this.data.stores); }

  storeFor(folder: string): { get(): NudgeStore; set(s: NudgeStore): void } {
    return {
      get: () => ({ ...(this.data.stores[folder] ?? EMPTY_STORE) }),
      set: (s) => {
        this.data.stores[folder] = { ...s };
        this.save();
      },
    };
  }

  private save() {
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      // Write then rename, so a crash mid-write cannot leave half a file.
      writeFileSync(this.file + '.tmp', JSON.stringify(this.data, null, 2), { mode: 0o600 });
      renameSync(this.file + '.tmp', this.file);
    } catch (e) {
      console.error('Chirp could not save its settings:', (e as Error).message);
    }
  }
}
