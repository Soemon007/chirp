import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { loadApiKey } from '../../src/core/config';

const dirWith = (env?: string) => {
  const dir = mkdtempSync(join(tmpdir(), 'chirp-test-'));
  if (env !== undefined) writeFileSync(join(dir, '.env'), env);
  return dir;
};
beforeEach(() => vi.stubEnv('SARVAM_API_KEY', ''));
afterEach(() => vi.unstubAllEnvs());

it.each([
  'SARVAM_API_KEY=abc', '\uFEFFSARVAM_API_KEY=abc\r\n', '# x\nOTHER=1\nexport SARVAM_API_KEY = "abc" # note\n', "SARVAM_API_KEY='abc'", 'SARVAM_API_KEY=abc # note',
])('reads %j', (env) => expect(loadApiKey([dirWith(env)])).toBe('abc'));

it('skips empty and missing files, and prefers the environment', () => {
  const dirs = [dirWith(), dirWith('SARVAM_API_KEY=\nX=1'), dirWith('SARVAM_API_KEY= # none'), dirWith('SARVAM_API_KEY=abc')];
  expect(loadApiKey(dirs)).toBe('abc');
  expect(loadApiKey(dirs.slice(0, 3))).toBeNull();
  vi.stubEnv('SARVAM_API_KEY', 'env');
  expect(loadApiKey(dirs)).toBe('env');
});
