/** The bubble's outline: a plain card with a small tail that points at the penguin, drawn as one line so that its edge and shadow have no seam. */
const NS = 'http://www.w3.org/2000/svg';
const TAIL = { half: 13, drop: 11 };

/** `reach`: how far the penguin's middle is from the right-hand edge. */
export function outline(w: number, h: number, reach = 79, radius = 18): string {
  const r = Math.min(radius, w / 2, h / 2);
  const x = Math.max(r + TAIL.half, Math.min(w - r - TAIL.half, w - reach));
  const n = (v: number) => v.toFixed(1);
  return `M${r} 0H${n(w - r)}A${r} ${r} 0 0 1 ${n(w)} ${r}V${n(h - r)}A${r} ${r} 0 0 1 ${n(w - r)} ${n(h)}`
    + `H${n(x + TAIL.half)}L${n(x + 2.5)} ${n(h + TAIL.drop - 1.5)}Q${n(x)} ${n(h + TAIL.drop + 0.5)} ${n(x - 2.5)} ${n(h + TAIL.drop - 1.5)}L${n(x - TAIL.half)} ${n(h)}`
    + `H${r}A${r} ${r} 0 0 1 0 ${n(h - r)}V${r}A${r} ${r} 0 0 1 ${r} 0Z`;
}

export class Shape {
  readonly el = document.createElementNS(NS, 'svg');
  private readonly path = document.createElementNS(NS, 'path');
  private middle = 79;
  private later = 0;
  private readonly radius = 18;

  constructor(private readonly host: HTMLElement) {
    this.el.classList.add('shape');
    this.el.setAttribute('aria-hidden', 'true');
    this.el.append(this.path);
    new ResizeObserver(() => this.trace()).observe(host);
  }

  reach(middle: number) { this.middle = middle; this.draw(); }

  /** Now, and again once the page has settled: a bubble that shrinks and grows back within one frame never reaches the observer. */
  draw() {
    this.trace();
    cancelAnimationFrame(this.later);
    this.later = requestAnimationFrame(() => this.trace());
  }

  private trace() {
    const { offsetWidth: w, offsetHeight: h } = this.host;
    if (w && h) this.path.setAttribute('d', outline(w, h, this.middle, this.radius));
  }
}
