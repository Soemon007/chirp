import type { BrowserWindow } from 'electron';
import { join } from 'node:path';

interface GlassAddon { LiquidGlassNative: new () => { addView(handle: Buffer, options: { cornerRadius: number }): number } }

/** The system's own frosted windows have a fixed corner. */
export const PLAIN_RADIUS = 10;
export const RADIUS = 24;

/** Real macOS glass (blur before macOS 26) with a corner radius of our choice. Null when the add-on isn't there. */
export function loadGlass(): ((win: BrowserWindow) => void) | null {
  if (process.platform !== 'darwin') return null;
  for (const file of [
    join(__dirname, 'glass.node'),
    join(__dirname, '..', 'node_modules', 'electron-liquid-glass', 'prebuilds', process.arch === 'arm64' ? 'darwin-arm64/node.napi.armv8.node' : 'darwin-x64/node.napi.node'),
  ]) {
    try {
      const addon = new (require(file) as GlassAddon).LiquidGlassNative();
      return (win) => { addon.addView(win.getNativeWindowHandle(), { cornerRadius: RADIUS }); };
    } catch { /* try the next one */ }
  }
  return null;
}
