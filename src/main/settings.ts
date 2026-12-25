import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { NudgeStore } from '../watch/nudger';

export const DEFAULT_SUFFIX = '@SarvamAI @SarvamForDevs #SarvamYearEndHackathon';

/** The part of Electron's safeStorage we use; null when the system cannot encrypt. */
export interface KeyVault {
  encrypt(plain: string): string;
  decrypt(cipher: string): string;
}

interface Data {
  folder: string | null;
  paused: boolean;
  suffix: string;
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
    };
  }
  return {
    folder: typeof o.folder === 'string' && o.folder ? o.folder : null,
    paused: o.paused === true,
    suffix: typeof o.suffix === 'string' && o.suffix.length <= 150 ? o.suffix : DEFAULT_SUFFIX,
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

  get folder() { return this.data.folder; }
  set folder(v: string | null) { this.data.folder = v; this.save(); }

  get paused() { return this.data.paused; }
  set paused(v: boolean) { this.data.paused = v; this.save(); }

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
  storeFor(folder: string): { get(): NudgeStore; set(s: NudgeStore): void } {
    return {
      get: () => ({ ...(this.data.stores[folder] ?? { lastNudgeAt: null, lastSeenHash: null }) }),
      set: ({ lastNudgeAt, lastSeenHash }) => {
        this.data.stores[folder] = { lastNudgeAt, lastSeenHash };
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
