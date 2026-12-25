import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { piece, Reel } from '../../src/main/reel';

describe('Reel', () => {
  const root = mkdtempSync(join(tmpdir(), 'reel-'));
  const reel = new Reel(root);
  const footage = { bytes: new Uint8Array([1, 2]), poster: 'data:,', seconds: 3 };

  it('names files so that any system takes them, and never overwrites one', async () => {
    const at = new Date(2026, 11, 25, 14, 5, 9);
    const a = await reel.keep(footage, 'my: app', 'a/b*.ts', at);
    const b = await reel.keep(footage, 'my: app', 'a/b*.ts', at);
    expect(a.file).toBe(join(root, 'my app', '2026-12-25 14.05.09 a b .ts.mp4'));
    expect(b.file).not.toBe(a.file);
    expect([...readFileSync(a.file)]).toEqual([1, 2]);
    expect(await reel.exists(a)).toBe(true);
    expect(await reel.exists({ ...a, file: join(root, 'gone.mp4') })).toBe(false);
  });

  it('only gives out its own videos', () => {
    expect(reel.owns(join(root, 'x', 'a.mp4'))).toBe(true);
    for (const file of [join(root, '..', 'a.mp4'), join(root, 'a.txt'), '/etc/passwd', root, `${root}-other/a.mp4`]) expect(reel.owns(file)).toBe(false);
  });

  it('reads ranges', () => {
    expect(piece(null, 10)).toEqual({ from: 0, to: 9 });
    expect(piece('bytes=0-', 10)).toEqual({ from: 0, to: 9 });
    expect(piece('bytes=2-5', 10)).toEqual({ from: 2, to: 5 });
    expect(piece('bytes=-3', 10)).toEqual({ from: 7, to: 9 });
    expect(piece('bytes=5-99', 10)).toEqual({ from: 5, to: 9 });
    for (const bad of ['bytes=-', 'bytes=10-', 'bytes=5-2', 'lines=1-2']) expect(piece(bad, 10)).toBeNull();
  });
});
