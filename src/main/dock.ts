import { execFile } from 'node:child_process';

/**
 * A low guess at how wide the Dock is, from `defaults read com.apple.dock`. macOS has no public way to ask.
 * Running apps make it wider than this, so whatever stands within the guess stands on the Dock.
 */
export function dockWidth(prefs: string): number {
  const tiles = (prefs.match(/"tile-data"\s*=/g)?.length ?? 0) + 2; // plus Finder and the Bin
  const size = Number(/\btilesize"?\s*=\s*"?([\d.]+)/.exec(prefs)?.[1] ?? 48);
  return tiles * Math.min(128, Math.max(16, size || 48));
}

export function readDockWidth(): Promise<number> {
  if (process.platform !== 'darwin') return Promise.resolve(0);
  return new Promise((done) => {
    execFile('/usr/bin/defaults', ['read', 'com.apple.dock'], { timeout: 3000, maxBuffer: 4 * 1024 * 1024 }, (err, out) => done(err ? 500 : dockWidth(out)));
  });
}
