import type { DeskState } from './desk-ipc';

export interface Step {
  title: string;
  body: string;
  /** The `data-tour` names to point at. The first one on the page wins. */
  at: string[];
  /** Shown once the user has done what the step asks. */
  done?: string;
  /** Keeps the card off the controls around the target when there is no room beside them. */
  corner?: boolean;
}

/** The five things to do, worded for what is on the screen right now. */
export function steps(s: DeskState): Step[] {
  const approved = s.media.filter((item) => item.review === 'approved').length;
  return [
    {
      title: 'Turn a post into a video',
      body: 'It takes five steps: film, approve, storyboard, adjust, export. Everything stays clickable, so you can do each step while you read.',
      at: [],
    },
    {
      title: 'Film your project',
      body: s.sample ? 'This sample brings its own shots. In your own project, you pick one window here and Chirp films only that window, without sound.'
        : s.source ? 'Take a screenshot, record the next 8 seconds, or save what just happened. Do this while your project is doing something worth showing.'
          : 'Click Find project windows, choose one, then start. Chirp films only that window, without sound. You can cover a private area first.',
      at: ['capture'],
      done: s.source ? 'Capture is on' : undefined,
    },
    {
      title: 'Approve the good shots',
      body: s.sample ? 'Every shot lands here. The sample shots come approved. Your own wait until you open one, watch it and approve it.'
        : 'Every shot lands here. Open one, watch it, then approve it. Chirp only uses shots you approved. You can import files too.',
      at: ['media'],
      done: approved ? `${approved} approved` : undefined,
    },
    {
      title: 'Let Chirp write the storyboard',
      body: s.plan ? 'Chirp picked the moments, matched your shots and wrote what the voice says. Regenerate storyboard tries again.'
        : s.story ? 'Click Generate storyboard. Chirp picks the moments, matches your shots and writes what the voice says.'
        : s.sample ? 'Click Full Project sample to load a post, then Generate storyboard.'
          : 'A video starts from a post. Click the penguin’s Write a post, make a draft, then click Make video on it. This panel fills in after that.',
      at: ['generate', 'storyboard'],
      done: s.plan ? `${s.plan.beats.length} scenes ready` : undefined,
    },
    {
      title: 'Adjust a scene, or don’t',
      body: s.plan ? 'Each card is one scene. Swap its shot, or move and remove it. Timing is optional. Lock keeps a scene when you regenerate.'
        : 'Each scene gets a card here once the storyboard is ready. You can swap its shot, move it, remove it, or lock it.',
      at: ['scene', 'storyboard'],
    },
    {
      title: 'Preview, then export',
      body: 'Pick captions or a voice at the top of the storyboard. Preview video, watch it, then Export MP4. If you change anything, preview again.',
      at: ['finish', 'storyboard'],
      done: s.preview ? 'Preview ready' : undefined,
      corner: true,
    },
  ];
}

const SEEN = 'video-tour-seen';
const GAP = 14;

export class Tour {
  private at = -1;
  private state: DeskState | null = null;
  private offered = false;
  private readonly spot = document.createElement('div');
  private readonly card = document.createElement('div');
  private readonly count = document.createElement('small');
  private readonly title = document.createElement('h2');
  private readonly body = document.createElement('p');
  private readonly done = document.createElement('p');
  private readonly back = document.createElement('button');
  private readonly next = document.createElement('button');

  constructor(private readonly opener: HTMLButtonElement) {
    this.spot.className = 'tour-spot';
    this.card.className = 'tour-card';
    this.card.setAttribute('role', 'dialog');
    this.card.setAttribute('aria-labelledby', 'tour-title');
    this.card.setAttribute('aria-describedby', 'tour-body');
    this.title.id = 'tour-title';
    this.title.tabIndex = -1;
    this.body.id = 'tour-body';
    this.done.className = 'tour-done';
    const skip = document.createElement('button');
    skip.textContent = 'Close';
    skip.className = 'tour-close';
    skip.onclick = () => this.close();
    this.back.textContent = 'Back';
    this.back.onclick = () => this.go(this.at - 1);
    this.next.className = 'primary';
    this.next.onclick = () => this.go(this.at + 1);
    const top = document.createElement('div'), foot = document.createElement('div');
    top.className = foot.className = 'tour-row';
    top.append(this.count, skip);
    foot.append(this.back, this.next);
    this.card.append(top, this.title, this.body, this.done, foot);
    this.spot.hidden = this.card.hidden = true;
    document.body.append(this.spot, this.card);

    opener.onclick = () => this.go(0);
    addEventListener('resize', () => this.place());
    addEventListener('scroll', () => this.place(), true);
    // Images and players change the layout after they load.
    new ResizeObserver(() => this.place()).observe(document.body);
    addEventListener('keydown', (event) => {
      if (this.at < 0) return;
      if (event.key === 'Escape') this.close();
      else if (this.card.contains(document.activeElement) && event.key === 'ArrowRight') this.go(Math.min(this.at + 1, steps(this.state!).length - 1));
      else if (this.card.contains(document.activeElement) && event.key === 'ArrowLeft') this.go(Math.max(this.at - 1, 0));
    });
  }

  /** Call after every render: the page may have replaced what the tour points at. */
  update(state: DeskState) {
    const watchable = !!state.preview && !this.state?.preview;
    this.state = state;
    this.opener.hidden = state.empty;
    if (state.empty) { if (this.at >= 0) this.close(false); return; }
    if (!this.offered) {
      this.offered = true;
      if (!localStorage.getItem(SEEN)) { this.go(0); return; }
    }
    if (this.at < 0) return;
    this.draw();
    // The player appears under the buttons, which are often at the bottom of the window.
    if (watchable && this.at === steps(state).length - 1) this.target()?.scrollIntoView({ block: 'start' });
  }

  private go(at: number) {
    if (!this.state) return;
    if (at >= steps(this.state).length) { this.close(); return; }
    this.at = at;
    this.draw();
    this.target()?.scrollIntoView({ block: 'nearest' });
    this.place();
    this.title.focus({ preventScroll: true });
  }

  private close(seen = true) {
    if (seen) localStorage.setItem(SEEN, '1');
    this.at = -1;
    this.spot.hidden = this.card.hidden = true;
    this.opener.focus({ preventScroll: true });
  }

  private target() {
    for (const name of steps(this.state!)[this.at]?.at ?? []) {
      const node = document.querySelector<HTMLElement>(`[data-tour="${name}"]`);
      if (node) return node;
    }
    return null;
  }

  private draw() {
    const all = steps(this.state!), step = all[this.at]!;
    this.count.textContent = this.at ? `Step ${this.at} of ${all.length - 1}` : 'How it works';
    this.title.textContent = step.title;
    this.body.textContent = step.body;
    this.done.textContent = step.done ? `✓ ${step.done}` : '';
    this.done.hidden = !step.done;
    this.back.hidden = this.at === 0;
    this.next.textContent = this.at === 0 ? 'Show me' : this.at === all.length - 1 ? 'Done' : 'Next';
    this.spot.hidden = this.card.hidden = false;
    this.place();
  }

  /** Beside the target if there is room, otherwise in the bottom corner. */
  private place() {
    if (this.at < 0) return;
    const { innerHeight: tall } = window, wide = document.documentElement.clientWidth;
    const { offsetWidth: w, offsetHeight: h } = this.card;
    const target = this.target(), box = target?.getBoundingClientRect();
    this.spot.classList.toggle('whole', !box);
    if (!box) { this.spot.removeAttribute('style'); this.move(this.card, (wide - w) / 2, (tall - h) / 2); return; }
    const top = Math.max(box.top - 5, 4), bottom = Math.min(box.bottom + 5, tall - 4);
    this.move(this.spot, box.left - 5, top);
    this.spot.style.width = `${box.width + 10}px`;
    this.spot.style.height = `${Math.max(bottom - top, 0)}px`;
    const y = Math.min(Math.max(top, GAP), tall - h - GAP);
    // Beside the whole section, so the card never hides the controls next to the target.
    const around = (target!.closest('section') ?? target!).getBoundingClientRect();
    if (around.right + GAP + w + GAP <= wide) this.move(this.card, around.right + GAP, y);
    else if (around.left - GAP - w >= GAP) this.move(this.card, around.left - GAP - w, y);
    else if (steps(this.state!)[this.at]!.corner) this.move(this.card, wide - w - GAP, tall - h - GAP);
    else if (bottom + GAP + h <= tall) this.move(this.card, Math.min(box.left, wide - w - GAP), bottom + GAP);
    else if (top - GAP - h >= GAP) this.move(this.card, Math.min(box.left, wide - w - GAP), top - GAP - h);
    else this.move(this.card, wide - w - GAP, tall - h - GAP);
  }

  private move(node: HTMLElement, left: number, top: number) {
    node.style.left = `${Math.round(left)}px`;
    node.style.top = `${Math.round(top)}px`;
  }
}
