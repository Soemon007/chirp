/** One encoded picture. `at` is in milliseconds. */
export interface Chunk { key: boolean; at: number; data: Uint8Array }
export interface Cut { key: boolean; /** Seconds from the start of the clip. */ at: number; duration: number; data: Uint8Array }

/** The last stretch of the screen, in memory. Anything older is dropped as new pictures come in. */
export class Ring {
  private chunks: Chunk[] = [];

  constructor(public keepMs: number) {}

  push(c: Chunk) {
    this.chunks.push(c);
    const start = this.start(c.at);
    if (start > 0) this.chunks = this.chunks.slice(start);
  }

  clear() { this.chunks = []; }

  get lastKeyAt(): number { return this.chunks.findLast((c) => c.key)?.at ?? -Infinity; }

  /** A clip can only begin at a key picture, so this is the last one that is old enough. A still screen may send nothing for minutes. */
  private start(now: number): number {
    const old = this.chunks.findLastIndex((c) => c.key && c.at <= now - this.keepMs);
    return old >= 0 ? old : this.chunks.findIndex((c) => c.key);
  }

  /** Everything up to now as a clip of at most the kept length. What is only there for decoding flashes by at the start. */
  cut(now: number): Cut[] {
    return this.interval(this.start(now), now, now - this.keepMs);
  }

  recorded(from: number, until: number): Cut[] {
    return this.interval(this.chunks.findIndex((chunk) => chunk.key && chunk.at >= from), until, from);
  }

  private interval(from: number, now: number, earliest: number): Cut[] {
    if (from < 0) return [];
    const chunks = this.chunks.slice(from).filter((chunk) => chunk.at <= now);
    if (!chunks.length) return [];
    const zero = Math.max(chunks[0]!.at, earliest);
    let last = -0.001;
    const cuts = chunks.map((c) => ({ key: c.key, data: c.data, duration: 0, at: (last = Math.max(last + 0.001, (c.at - zero) / 1000)) }));
    cuts.forEach((c, i) => { c.duration = Math.max(0.001, (cuts[i + 1]?.at ?? Math.max(c.at + 0.05, (now - zero) / 1000)) - c.at); });
    return cuts;
  }
}
