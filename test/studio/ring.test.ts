import { describe, expect, it } from 'vitest';
import { Ring } from '../../src/studio/ring';

const fill = (ring: Ring, from: number, to: number, step = 100, keyEvery = 2000) => {
  for (let at = from; at <= to; at += step) ring.push({ key: (at - from) % keyEvery === 0, at, data: new Uint8Array([1]) });
};

describe('Ring', () => {
  it('keeps the last 30 seconds and nothing older than the key picture before them', () => {
    const ring = new Ring(30_000);
    fill(ring, 0, 100_000);
    const cut = ring.cut(100_000);
    const end = cut.at(-1)!;
    expect(cut[0]!.key).toBe(true);
    expect(end.at + end.duration).toBeCloseTo(30, 0);
    expect(cut.length).toBeLessThanOrEqual(321);
  });

  it('gives what there is when it has only just begun', () => {
    const ring = new Ring(30_000);
    fill(ring, 5000, 9000);
    expect(ring.cut(9000)[0]).toMatchObject({ at: 0, key: true });
    expect(ring.cut(9000).at(-1)!.at).toBeCloseTo(4, 1);
  });

  it('holds a still screen until now', () => {
    const ring = new Ring(30_000);
    fill(ring, 0, 1000);
    const end = ring.cut(21_000).at(-1)!;
    expect(end.at + end.duration).toBeCloseTo(21, 1);
    const later = ring.cut(500_000).at(-1)!;
    expect(later.at + later.duration).toBeCloseTo(30, 0);
  });

  it('has times that only go up, and starts at a key picture', () => {
    const ring = new Ring(30_000);
    ring.push({ key: false, at: 0, data: new Uint8Array() });
    expect(ring.cut(10)).toEqual([]);
    fill(ring, 100, 60_000);
    const cut = ring.cut(60_000);
    expect(cut.every((c, i) => c.duration > 0 && (i === 0 || c.at > cut[i - 1]!.at))).toBe(true);
    ring.clear();
    expect(ring.cut(60_000)).toEqual([]);
  });

  it('records only from a keyframe after the voice command and stops at the requested cut', () => {
    const ring = new Ring(15_000);
    for (let at = 0; at <= 9000; at += 1000) {
      ring.push({ key: at % 2000 === 0, at, data: new Uint8Array([at / 1000]) });
    }
    const cut = ring.recorded(2500, 7500);
    expect(cut[0]).toMatchObject({ key: true, at: 0, data: new Uint8Array([4]) });
    const last = cut.at(-1)!;
    expect(last.data).toEqual(new Uint8Array([7]));
    expect(last.at + last.duration).toBeCloseTo(3.5);
  });
});
