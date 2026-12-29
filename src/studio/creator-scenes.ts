import { storyFps } from '../video/pacing';
import { clickFrames, type CompiledScene } from '../video/timeline';
import type { OpeningTitle, Region, RenderMetric, StoryDiagram, StoryStyle } from '../video/types';

export const theme = {
  font: '-apple-system, "Segoe UI", "Nirmala UI", sans-serif', ink: '#F8FCF7', subtle: '#B9D0CA',
  accent: '#ABECB9', canvas: '#0A191A', panel: '#142C2E', edge: '#3A5B58',
};
export type Context = OffscreenCanvasRenderingContext2D;
export type VisualFrame = { image: CanvasImageSource; width: number; height: number };
export type Bounds = { x: number; y: number; width: number; height: number };
const mediaBounds = { x: 64, y: 328, width: 878, height: 916 };

export function lines(ctx: Context, text: string, width: number): string[] {
  const result: string[] = [];
  let line = '';
  for (const word of text.trim().split(/\s+/u)) {
    const next = line ? line + ' ' + word : word;
    if (line && ctx.measureText(next).width > width) { result.push(line); line = word; }
    else line = next;
  }
  if (line) result.push(line);
  return result;
}

export function face(ctx: Context, size: number, weight = 650) {
  ctx.font = `${weight} ${size}px ${theme.font}`;
}

export function write(ctx: Context, value: string, x: number, y: number, width: number, size: number,
  maximum: number, color = theme.ink, weight = 650) {
  face(ctx, size, weight);
  ctx.fillStyle = color;
  const wrapped = lines(ctx, value, width);
  wrapped.slice(0, maximum).forEach((line, i) => {
    const clipped = i === maximum - 1 && wrapped.length > maximum;
    ctx.fillText(clipped ? line + '…' : line, x, y + size * 1.17 * i, width);
  });
}

export function panel(ctx: Context, bounds: Bounds, fill: string, radius = 30) {
  ctx.beginPath();
  ctx.roundRect(bounds.x, bounds.y, bounds.width, bounds.height, radius);
  ctx.fillStyle = fill;
  ctx.fill();
}

function focused(frame: VisualFrame, focus: Region | undefined) {
  if (!focus) return { x: 0, y: 0, width: frame.width, height: frame.height };
  const width = Math.min(1, Math.max(0.36, focus.width * 1.18));
  const height = Math.min(1, Math.max(0.30, focus.height * 1.28));
  const x = Math.max(0, Math.min(1 - width, focus.x + (focus.width - width) / 2));
  const y = Math.max(0, Math.min(1 - height, focus.y + (focus.height - height) / 2));
  return { x: x * frame.width, y: y * frame.height, width: width * frame.width, height: height * frame.height };
}

export function drawMedia(ctx: Context, frame: VisualFrame, bounds: Bounds, focus?: Region, cover = false, zoom = 1, sourceCrop?: Bounds) {
  const crop = sourceCrop ?? focused(frame, focus);
  const scale = (cover ? Math.max : Math.min)(bounds.width / crop.width, bounds.height / crop.height) * zoom;
  const w = crop.width * scale, h = crop.height * scale;
  const x = bounds.x + (bounds.width - w) / 2, y = bounds.y + (bounds.height - h) / 2;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(Math.max(x, bounds.x), Math.max(y, bounds.y), Math.min(w, bounds.width), Math.min(h, bounds.height), 24);
  ctx.clip();
  ctx.drawImage(frame.image, crop.x, crop.y, crop.width, crop.height, x, y, w, h);
  ctx.restore();
}

function title(ctx: Context, opening: OpeningTitle, at: number, reduced: boolean) {
  const until = opening.durationMs / 1000;
  if (at >= until) return;
  const phase = reduced ? 1 : Math.min(1, 0.32 + at * 4);
  ctx.save();
  ctx.globalAlpha = opening.animation === 'fade' ? phase : 1;
  ctx.translate(64, opening.animation === 'slide' ? 215 + (1 - phase) * 35 : 215);
  const scale = opening.animation === 'subtle_scale' ? 0.96 + phase * 0.04 : 1;
  ctx.scale(scale, scale);
  const shared = opening.projectName.toLowerCase() === opening.displayTitle.toLowerCase();
  if (!shared) write(ctx, opening.projectName, 0, 0, 878, 38, 1, theme.accent, 720);
  write(ctx, opening.displayTitle, 0, shared ? 28 : 83, 878, 68, 2, theme.ink, 750);
  ctx.restore();
}

function drawDiagram(ctx: Context, diagram: StoryDiagram) {
  const x = 104, width = 792, h = 110, gap = 103;
  const diagramHeight = diagram.nodes.length * h + (diagram.nodes.length - 1) * gap;
  const start = 818 - diagramHeight / 2;
  const positions = new Map(diagram.nodes.map((node, index) => [node.id, start + index * (h + gap)]));
  diagram.edges.forEach((edge, index) => {
    const from = positions.get(edge.from)!, to = positions.get(edge.to)!;
    const forward = from < to;
    const y = from + h / 2, end = to + h / 2;
    const lane = x + 20 + index * 21;
    ctx.strokeStyle = theme.accent;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(x + 96, y);
    ctx.lineTo(lane, y);
    ctx.lineTo(lane, end);
    ctx.lineTo(x + 96, end);
    ctx.stroke();
    write(ctx, edge.label, lane + 24, forward ? to - 52 : from - 52, width - 130, 31, 1, theme.subtle);
  });
  for (const node of diagram.nodes) {
    const y = positions.get(node.id)!;
    panel(ctx, { x: x + 96, y, width: width - 96, height: h }, theme.panel, 25);
    write(ctx, node.label, x + 126, y + 70, width - 156, 46, 1);
  }
}

function drawMetrics(ctx: Context, metrics: RenderMetric[], hasMedia: boolean) {
  const width = metrics.length > 1 ? 424 : 870;
  const y = hasMedia ? 1249 : 837;
  metrics.slice(-2).forEach((metric, index) => {
    const x = 64 + index * (width + 20);
    panel(ctx, { x, y, width, height: metric.conditions ? 116 : 86 }, '#102B29', 22);
    write(ctx, metric.label, x + 24, y + 54, width - 48, 43, 1, theme.accent, 740);
    if (metric.conditions) write(ctx, metric.conditions, x + 24, y + 93, width - 48, 25, 1, theme.subtle);
  });
}

export interface SceneFrame {
  scene: CompiledScene; frame: number; sceneFrame: number; sample: boolean; opening: OpeningTitle; style: StoryStyle;
  picture?: VisualFrame; facecam?: VisualFrame; caption: string; diagram?: StoryDiagram; metrics: RenderMetric[];
  closing: boolean; openingBeat: boolean; metricSlots: number;
}

export function paintScene(ctx: Context, input: SceneFrame) {
  const { scene, sceneFrame, picture, facecam, caption, diagram, metrics, closing, style } = input;
  const tint = ctx.createLinearGradient(0, 0, 930, 1840);
  tint.addColorStop(0, '#183C3B');
  tint.addColorStop(0.57, theme.canvas);
  tint.addColorStop(1, '#081113');
  ctx.fillStyle = tint;
  ctx.fillRect(0, 0, 1080, 1920);

  const layout = scene.visual?.shot.layout;
  const first = input.frame / storyFps < input.opening.durationMs / 1000;
  const motion = style.effects && !style.reducedMotion;
  if (picture) {
    const bounds = layout === 'full_screen_candid' ? { x: 38, y: first ? 449 : 215, width: 930, height: first ? 810 : 1114 } :
      layout === 'screen_candid_split' ? { ...mediaBounds, y: first ? 443 : 250, height: 580 } :
        layout === 'screen_with_facecam' ? { ...mediaBounds, y: first ? 445 : 314, height: first ? 700 : 864 } :
        layout === 'screenshot_montage' ? { ...mediaBounds, y: first ? 441 : 306, height: first ? 800 : 996 } :
          { ...mediaBounds, y: first ? 443 : 312, height: first ? 764 : 922 };
    const cover = layout === 'full_screen_candid' && (picture.width / picture.height < 1.17 || !!scene.visual?.focus);
    const click = scene.transition === 'camera_click' && motion ? 0.02 * Math.max(0, 1 - sceneFrame / 5) : 0;
    const push = scene.transition === 'push_in' && motion ? 0.025 * Math.min(1, sceneFrame / 24) : 0;
    ctx.save();
    if (scene.transition === 'quick_fade') ctx.globalAlpha = Math.min(1, 0.45 + sceneFrame / 8);
    drawMedia(ctx, picture, bounds, scene.visual?.focus, cover, 1 + click + push);
    ctx.restore();
    if (facecam) {
      const inset = layout === 'screen_candid_split' ? { x: 64, y: first ? 1040 : 853, width: 878, height: first ? 290 : 444 } :
        { x: 639, y: 1010, width: 287, height: 255 };
      panel(ctx, { x: inset.x - 8, y: inset.y - 8, width: inset.width + 16, height: inset.height + 16 }, theme.edge, 32);
      drawMedia(ctx, facecam, inset, undefined, layout !== 'screen_candid_split');
    }
  }
  if (diagram && !picture) drawDiagram(ctx, diagram);

  if (input.sample) write(ctx, 'SYNTHETIC SAMPLE', 64, 128, 878, 29, 1, theme.accent, 740);
  const note = scene.visual?.media.note;
  if (note) write(ctx, note, 64, 1407, 878, 30, 1, theme.subtle);
  if (scene.transition === 'camera_click' && motion && style.flash && sceneFrame < clickFrames) {
    ctx.fillStyle = `rgba(235,255,248,${0.23 * (1 - sceneFrame / clickFrames)})`;
    ctx.fillRect(0, 0, 1080, 1920);
  }
  title(ctx, input.opening, input.frame / storyFps, style.reducedMotion || !style.effects);
  drawMetrics(ctx, metrics, !!picture || !!diagram);
  if (!picture && !diagram && !metrics.length) {
    ctx.save();
    if (scene.transition === 'quick_fade') ctx.globalAlpha = Math.min(1, 0.65 + sceneFrame / 10);
    ctx.fillStyle = theme.accent;
    ctx.fillRect(66, closing ? 685 : 657, 76, 7);
    write(ctx, caption, 64, closing ? 798 : 780, 870, 75, 4, theme.ink, 710);
    ctx.restore();
  } else {
    panel(ctx, { x: 64, y: 1440, width: 878, height: 164 }, '#0A171B', 28);
    write(ctx, caption, 94, 1508, 818, 52, 2);
  }
}
