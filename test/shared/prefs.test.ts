import { describe, expect, it } from 'vitest';
import { cleanPrefs, DEFAULTS, isKeys, keysFrom, keysLabel } from '../../src/shared/prefs';
import { parseSettingsAction } from '../../src/main/settings-window';
import { vi } from 'vitest';

vi.mock('electron', () => ({ app: {}, BrowserWindow: class {}, ipcMain: { on() {} } }));

describe('cleanPrefs', () => {
  it('gives the defaults for nothing and for nonsense', () => {
    expect(cleanPrefs(null)).toEqual(DEFAULTS);
    expect(cleanPrefs({ size: 'big', text: 7, calm: 'yes', often: 'always', tellKeys: 'A', suffix: 'x'.repeat(151), napSize: NaN, clipSeconds: 3000 })).toEqual(DEFAULTS);
  });
  it('keeps sliders within their ends', () => {
    expect(cleanPrefs({ size: 9, napSize: 0, volume: -1 })).toMatchObject({ size: 1.4, napSize: 0.5, volume: 0.1 });
  });
  it('changes only what it is given, and drops what it does not know', () => {
    const base = cleanPrefs({ language: 'english', size: 1.2 });
    const next = cleanPrefs({ calm: true, folder: '/etc' }, base);
    expect(next).toEqual({ ...base, calm: true });
  });
});

describe('shortcuts', () => {
  const press = (code: string, mods: Partial<KeyboardEvent> = {}) => ({ code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods });
  it('needs a modifier that is not only Shift', () => {
    expect(isKeys('Shift+A')).toBe(false);
    expect(isKeys('A')).toBe(false);
    expect(isKeys('CommandOrControl+Shift+Y')).toBe(true);
    expect(isKeys('Alt+F5')).toBe(true);
  });
  it('reads what is pressed on each kind of keyboard', () => {
    expect(keysFrom(press('KeyR', { metaKey: true, altKey: true }), true)).toBe('CommandOrControl+Alt+R');
    expect(keysFrom(press('KeyR', { ctrlKey: true, altKey: true }), false)).toBe('CommandOrControl+Alt+R');
    expect(keysFrom(press('KeyR', { ctrlKey: true }), true)).toBe('Control+R');
    expect(keysFrom(press('KeyR'), true)).toBeNull();
    expect(keysFrom(press('ShiftLeft', { ctrlKey: true, shiftKey: true }), false)).toBeNull();
  });
  it('is written the way the keyboard is labelled', () => {
    expect(keysLabel(DEFAULTS.clipKeys, true)).toBe('Cmd+Option+R');
    expect(keysLabel(DEFAULTS.clipKeys, false)).toBe('Ctrl+Alt+R');
  });
});

it('only lets known settings actions through', () => {
  expect(parseSettingsAction({ type: 'folder', path: '/etc' })).toEqual({ type: 'folder' });
  expect(parseSettingsAction({ type: 'key', key: ' abc ' })).toEqual({ type: 'key', key: 'abc' });
  for (const bad of [null, 'folder', { type: 'quit' }, { type: 'prefs' }, { type: 'key', key: 5 }]) expect(parseSettingsAction(bad)).toBeNull();
});
