import { storyFps } from '../video/pacing';
import { clickFrames } from '../video/timeline';
import { validRegion, type Region } from '../video/types';
import { drawMedia, face, lines, panel, theme, write, type Bounds, type Context, type SceneFrame } from './creator-scenes';

export const landscapeCaption = { x: 124, y: 944, width: 1672, height: 106, size: 44, inset: 30 };

/** Expand around the selected evidence to fill a wide pane. Draw with contain, including when the expanded crop
 * reaches a source edge. Invalid or tiny regions use the original frame. */
export function landscapeCrop(width: number, height: number, bounds: Bounds, region?: Region): Bounds {
  if (!validRegion(region) || region.width < 0.025 || region.height < 0.025) return { x: 0, y: 0, width, height };
  const ratio = (bounds.width / bounds.height) / (width / height);
  const paddedWidth = Math.max(0.48, region.width * 1.15);
  const paddedHeight = Math.max(0.38, region.height * 1.22);
  const w = Math.min(1, Math.max(paddedWidth, paddedHeight * ratio));
  const h = Math.min(1, Math.max(paddedHeight, paddedWidth / ratio));
  const x = Math.max(0, Math.min(1 - w, region.x + (region.width - w) / 2));
  const y = Math.max(0, Math.min(1 - h, region.y + (region.height - h) / 2));
  return { x: x * width, y: y * height, width: w * width, height: h * height };
}

function paintOpening(ctx: Context, input: SceneFrame, motion: boolean) {
  const { opening } = input;
  const at = input.frame / storyFps;
  if (at >= opening.durationMs / 1000) return;
  const progress = motion ? Math.min(1, 0.32 + at * 4) : 1;
  ctx.save();
  ctx.globalAlpha = opening.animation === 'fade' ? progress : 1;
  ctx.translate(65 + (opening.animation === 'slide' ? -28 * (1 - progress) : 0), 40);
  if (opening.animation === 'subtle_scale') ctx.scale(0.96 + 0.04 * progress, 0.96 + 0.04 * progress);
  const nameOnly = opening.projectName.toLowerCase() === opening.displayTitle.toLowerCase();
  write(ctx, opening.projectName, 0, nameOnly ? 57 : 25, 1250, nameOnly ? 56 : 28, 1, nameOnly ? theme.ink : theme.accent, 750);
  if (!nameOnly) write(ctx, opening.displayTitle, 0, 79, 1330, 50, 1, theme.ink, 750);
  ctx.restore();
}

function paintWideDiagram(ctx: Context, diagram: NonNullable<SceneFrame['diagram']>, bounds: Bounds) {
  const gap = 36;
  const width = (bounds.width - (diagram.nodes.length - 1) * gap) / diagram.nodes.length;
  const height = 126;
  const top = bounds.y + (bounds.height - height) / 2;
  const positions = new Map(diagram.nodes.map((node, index) => [node.id, bounds.x + index * (width + gap)]));
  for (const [index, edge] of diagram.edges.entries()) {
    const from = positions.get(edge.from)! + width / 2, to = positions.get(edge.to)! + width / 2;
    const lane = top - 38 - index * 40;
    ctx.beginPath();
    ctx.moveTo(from, top);
    ctx.lineTo(from, lane);
    ctx.lineTo(to, lane);
    ctx.lineTo(to, top - 8);
    ctx.lineTo(to - 9, top - 19);
    ctx.moveTo(to, top - 8);
    ctx.lineTo(to + 9, top - 19);
    ctx.lineWidth = 3;
    ctx.strokeStyle = theme.accent;
    ctx.stroke();
    write(ctx, edge.label, Math.min(from, to) + 10, lane - 8, Math.abs(to - from) - 20, 22, 1, theme.subtle);
  }
  for (const node of diagram.nodes) {
    const x = positions.get(node.id)!;
    panel(ctx, { x, y: top, width, height }, theme.panel, 18);
    write(ctx, node.label, x + 25, top + 76, width - 50, 39, 1);
  }
}

function paintMetrics(ctx: Context, input: SceneFrame) {
  if (!input.metrics.length) return;
  const width = input.metricSlots > 1 ? 540 : 620;
  const metrics = input.metrics.slice(-2);
  const total = Math.min(input.metricSlots, 2) * (width + 18) - 18;
  const y = input.picture || input.diagram ? 838 : 426;
  for (const [i, metric] of metrics.entries()) {
    const x = (1920 - total) / 2 + i * (width + 18);
    panel(ctx, { x, y, width, height: 86 }, theme.panel, 14);
    write(ctx, metric.label, x + 24, y + (metric.conditions ? 40 : 55), width - 48, 37, 1, theme.accent, 740);
    if (metric.conditions) write(ctx, metric.conditions, x + 24, y + 71, width - 48, 24, 1, theme.subtle);
  }
}

export function paintLandscape(ctx: Context, input: SceneFrame) {
  const { scene, sceneFrame, style, picture, facecam } = input;
  const motion = style.effects && !style.reducedMotion;
  const background = ctx.createLinearGradient(0, 0, 1920, 1080);
  background.addColorStop(0, '#153432');
  background.addColorStop(0.65, '#0B191B');
  background.addColorStop(1, '#081113');
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, 1920, 1080);

  const top = input.openingBeat ? 139 : 77;
  const bounds: Bounds = { x: 64, y: top, width: 1792, height: (input.metricSlots ? 823 : 925) - top };
  const candidCutaway = scene.visual?.shot.layout === 'full_screen_candid';
  const split = scene.visual?.shot.layout === 'screen_candid_split';
  if (picture) {
    const insetWidth = facecam ? (split ? 425 : 340) : 0;
    const main = insetWidth ? { ...bounds, width: bounds.width - insetWidth - 26 } : bounds;
    const source = landscapeCrop(picture.width, picture.height, main, scene.visual?.focus);
    ctx.save();
    if (scene.transition === 'quick_fade' && !scene.hold) ctx.globalAlpha = Math.min(1, 0.45 + sceneFrame / 8);
    const candidBounds = candidCutaway ? { ...main, x: 284, width: 1352 } : main;
    drawMedia(ctx, picture, candidBounds, undefined, false, 1, source);
    ctx.restore();
    if (facecam) {
      const insetHeight = split ? Math.min(main.height, 570) : Math.min(main.height, 305);
      const inset = { x: main.x + main.width + 26, y: split ? top + (main.height - insetHeight) / 2 : top + main.height - insetHeight,
        width: insetWidth, height: insetHeight };
      drawMedia(ctx, facecam, inset);
    }
  } else if (input.diagram) {
    paintWideDiagram(ctx, input.diagram, bounds);
  }
  if (scene.transition === 'camera_click' && motion && style.flash && sceneFrame < clickFrames) {
    ctx.fillStyle = `rgba(235,255,248,${0.23 * (1 - sceneFrame / clickFrames)})`;
    ctx.fillRect(0, 0, 1920, 1080);
  }
  if (input.sample) {
    ctx.save();
    ctx.textAlign = 'right';
    write(ctx, 'SYNTHETIC SAMPLE', 1855, 53, 350, 25, 1, theme.accent, 750);
    ctx.restore();
  }
  paintOpening(ctx, input, motion);
  paintMetrics(ctx, input);
  if (scene.visual?.media.note?.startsWith('Later demo')) {
    write(ctx, scene.visual.media.note, 66, top - 12, 720, 21, 1, theme.subtle);
  }

  if (!picture && !input.diagram && !input.metrics.length) {
    write(ctx, input.caption, 268, 486, 1384, 70, 3, theme.ink, 710);
    return;
  }

  const dock = landscapeCaption;
  panel(ctx, dock, '#071416', 20);
  face(ctx, dock.size);
  const captionLines = lines(ctx, input.caption, dock.width - dock.inset * 2);
  ctx.save();
  ctx.textAlign = 'center';
  write(ctx, input.caption, 960, dock.y + (captionLines.length === 1 ? 69 : 45), dock.width - dock.inset * 2, dock.size, 2);
  ctx.restore();
}
