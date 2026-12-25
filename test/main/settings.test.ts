import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { EMPTY_STORE } from '../../src/watch/nudger';
import { DEFAULTS } from '../../src/shared/prefs';
import { Settings, type KeyVault } from '../../src/main/settings';

const store = { lastNudgeAt: 5, lastSeenHash: 'abc', lastPostHash: 'def', asked: 2, lastQuestionAt: 7 };

let dir: string;
let file: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'chirp-')); file = join(dir, 'sub', 'settings.json'); });
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));

const vault: KeyVault = {
  encrypt: (s) => 'enc:' + Buffer.from(s).toString('hex'),
  decrypt: (s) => Buffer.from(s.slice(4), 'hex').toString(),
};

it('starts with defaults', () => {
  const s = new Settings(file, vault);
  expect([s.folder, s.paused, s.key, s.suffix]).toEqual([null, false, null, DEFAULTS.suffix]);
});

it('remembers everything, keeping each folder\'s nudges apart', () => {
  const s = new Settings(file, vault);
  s.folder = 'C:\\code\\app';
  s.paused = true;
  s.key = 'sk_secret';
  s.language = 'english';
  s.screenshots = false;
  s.storeFor('a').set(store);
  const again = new Settings(file, vault);
  expect([again.folder, again.paused, again.key]).toEqual(['C:\\code\\app', true, 'sk_secret']);
  expect(again.storeFor('a').get()).toEqual(store);
  expect([again.language, again.screenshots]).toEqual(['english', false]);
  expect(again.storeFor('b').get()).toEqual(EMPTY_STORE);
  expect(readFileSync(file, 'utf8')).not.toContain('sk_secret');
});

it('keeps the key in memory only when it cannot be encrypted', () => {
  const s = new Settings(file, null);
  s.key = 'sk_secret';
  expect(s.key).toBe('sk_secret');
  expect(readFileSync(file, 'utf8')).not.toContain('sk_secret');
  expect(new Settings(file, null).key).toBeNull();
});

it('treats a key it cannot decrypt as missing', () => {
  new Settings(file, vault).key = 'sk_secret';
  expect(new Settings(file, { ...vault, decrypt: () => { throw new Error('other account'); } }).key).toBeNull();
});

it.each(['{half', '[]', 'null', '{"folder":7,"paused":"yes","suffix":null,"stores":{"a":{"lastNudgeAt":"x"},"b":3}}'])('survives a damaged file: %s', (raw) => {
  new Settings(file, vault).paused = false;
  writeFileSync(file, raw);
  const s = new Settings(file, vault);
  expect([s.folder, s.paused, s.suffix]).toEqual([null, false, DEFAULTS.suffix]);
  expect(s.storeFor('a').get()).toEqual(EMPTY_STORE);
});
