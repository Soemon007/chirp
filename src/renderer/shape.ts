/**
 * The bubble's outline: an uneven sheet with folded shards on its edges, cut from the same planes as the penguin.
 * The shards keep their size and place while the sheet grows with its contents. The angrier, the sharper.
 */
type Point = readonly [x: number, y: number];

const NS = 'http://www.w3.org/2000/svg';
const LAYERS = ['shard-corner', 'sheet', 'sheet-left', 'sheet-right', 'ridge-dark', 'ridge-lit', 'spike', 'spike-dark', 'cap', 'cap-dark'] as const;
type Layer = (typeof LAYERS)[number];

/** `reach`: how far the penguin's middle is from the right-hand edge. The peak on the lower edge points at it. */
export function planes(w: number, h: number, level = 0, reach = 79): Record<Layer, Point[]> {
  const k = 1 + level * 0.14;
  const up = (y: number) => y * k;
  const r = w - 400; // The right-hand shards stay with the right-hand corner.
  const c = r + Math.max(-w * 0.4, Math.min(5, 79 - reach));
  return {
    'shard-corner': [[-7, 35], [-4, 24], [24, up(-9)], [33, -3], [30, 6], [2, 36]],
    sheet: [[1, 32], [30, 1], [106, 4], [162, 9], [240, up(-6)], [354 + r, 0], [392 + r, 4], [401 + r, 44], [397 + r, h - 34], [402 + r, h - 6], [388 + r, h + 5], [286 + r, h], [124, h + 4], [18, h - 1], [-3, h - 24]],
    'sheet-left': [[1, 32], [30, 1], [106, 4], [78, 30], [26, h * 0.62], [-1, h * 0.55]],
    'sheet-right': [[400 + r, h * 0.48], [397 + r, h - 34], [402 + r, h - 6], [388 + r, h + 5], [286 + r, h], [214 + r, h + 1.8], [318 + r, h - 34]],
    'ridge-dark': [[100, 5], [178, 14], [252, up(-7)], [194, up(-17)], [162, 7]],
    'ridge-lit': [[100, 5], [114, up(-8)], [162, 7], [178, 14]],
    spike: [[350 + r, up(-4)], [398 + r, up(-15)], [406 + r, 37]],
    'spike-dark': [[398 + r, up(-15)], [406 + r, 37], [383 + r, 10]],
    cap: [[276 + c, h - 1], [331 + c, h - 12 - level], [396 + c, h + 7], [352 + c, h + 7], [312 + c, h + 8]],
    'cap-dark': [[276 + c, h - 1], [331 + c, h - 12 - level], [312 + c, h + 8]],
  };
}

export class Shape {
  readonly el = document.createElementNS(NS, 'svg');
  private readonly parts = new Map<Layer, SVGPolygonElement>();

  constructor(private readonly host: HTMLElement) {
    this.el.classList.add('shape');
    this.el.setAttribute('aria-hidden', 'true');
    for (const layer of LAYERS) {
      const p = document.createElementNS(NS, 'polygon');
      p.classList.add(layer);
      this.parts.set(layer, p);
      this.el.append(p);
    }
    new ResizeObserver(() => this.draw()).observe(host);
  }

  private middle = 79;
  reach(middle: number) { this.middle = middle; this.draw(); }

  draw() {
    const { offsetWidth: w, offsetHeight: h } = this.host;
    if (!w || !h) return;
    for (const [layer, points] of Object.entries(planes(w, h, Number(this.host.dataset.level ?? 0), this.middle)) as [Layer, Point[]][]) {
      this.parts.get(layer)!.setAttribute('points', points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' '));
    }
  }
}
