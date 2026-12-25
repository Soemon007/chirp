import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { DEFAULT_SUFFIX, Settings, type KeyVault } from '../../src/main/settings';

let dir: string;
let file: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'chirp-')); file = join(dir, 'sub', 'settings.json'); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const vault: KeyVault = {
  encrypt: (s) => 'enc:' + Buffer.from(s).toString('hex'),
  decrypt: (s) => Buffer.from(s.slice(4), 'hex').toString(),
};

it('starts with defaults', () => {
  const s = new Settings(file, vault);
  expect([s.folder, s.paused, s.key, s.suffix]).toEqual([null, false, null, DEFAULT_SUFFIX]);
});

it('remembers everything, keeping each folder\'s nudges apart', () => {
  const s = new Settings(file, vault);
  s.folder = 'C:\\code\\app';
  s.paused = true;
  s.key = 'sk_secret';
  s.storeFor('a').set({ lastNudgeAt: 5, lastSeenHash: 'abc' });
  const again = new Settings(file, vault);
  expect([again.folder, again.paused, again.key]).toEqual(['C:\\code\\app', true, 'sk_secret']);
  expect(again.storeFor('a').get()).toEqual({ lastNudgeAt: 5, lastSeenHash: 'abc' });
  expect(again.storeFor('b').get()).toEqual({ lastNudgeAt: null, lastSeenHash: null });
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
  expect([s.folder, s.paused, s.suffix]).toEqual([null, false, DEFAULT_SUFFIX]);
  expect(s.storeFor('a').get()).toEqual({ lastNudgeAt: null, lastSeenHash: null });
});
