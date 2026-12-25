import { ALL_FORMATS, BlobSource, BufferTarget, CanvasSink, CanvasSource, Input, Mp4OutputFormat, Output, canEncodeVideo } from 'mediabunny';
import type { Shot } from '../core/story';
import { portrait } from '../renderer/penguin';
import type { Footage, StudioJob } from '../shared/studio';
import { toDataUrl } from './still';

/** Upright, so it fills a phone in the X and LinkedIn feeds. */
const W = 1080;
const H = 1350;
const FPS = 30;
const FONT = '-apple-system, "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif';
const NIGHT = '#1f2742';
const SNOW = '#fbfaf7';
const AMBER = '#ffb938';
const ORANGE = '#f2703f';
const RUST = '#cf4a20';

type Ctx = OffscreenCanvasRenderingContext2D;
type Point = readonly [number, number];
type Picture = { canvas: HTMLCanvasElement | OffscreenCanvas };

const ease = (t: number) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;

function shape(ctx: Ctx, color: string, points: readonly Point[]) {
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

function wrap(ctx: Ctx, text: string, width: number): string[] {
  const lines: string[] = [];
  for (const word of text.split(/\s+/)) {
    const last = lines.at(-1);
    if (last !== undefined && ctx.measureText(`${last} ${word}`).width <= width) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

/** As large as fits. `bottom` is where the last line ends. */
function write(ctx: Ctx, text: string, x: number, bottom: number, width: number, size: number, most: number, color = SNOW) {
  let lines: string[];
  do {
    ctx.font = `800 ${size}px ${FONT}`;
    lines = wrap(ctx, text, width);
    size -= 3;
  } while (size > 26 && (lines.length > most || lines.some((l) => ctx.measureText(l).width > width)));
  ctx.fillStyle = color;
  lines.forEach((l, i) => ctx.fillText(l, x, bottom - (lines.length - 1 - i) * size * 1.22));
}

async function draw(svg: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.replace('width="160" height="150"', 'width="640" height="600"'))}`;
  await img.decode();
  return img;
}

async function cast() {
  const both = async (mood: Parameters<typeof portrait>[0]) => ({ shut: await draw(portrait(mood)), open: await draw(portrait(mood, 0.8)) });
  return { calm: await both('calm'), angry: await both('angry'), happy: await both('happy') };
}
type Cast = Awaited<ReturnType<typeof cast>>;

/** The penguin in its folder, standing on the bottom edge. `x` is its middle. */
function perch(ctx: Ctx, who: Cast[keyof Cast], x: number, scale: number, name: string, t: number, talking: boolean) {
  const left = x - 86 * scale;
  const y = (v: number) => H - (162 - v) * scale;
  const at = (v: number) => left + v * scale;
  shape(ctx, '#b93a18', [[at(2), H], [at(2), y(90)], [at(56), y(90)], [at(68), y(100)], [at(170), y(100)], [at(170), H]]);
  const breath = Math.sin(t * 2.2) * 1.2 * scale;
  ctx.drawImage(talking && Math.sin(t * 26) > 0 ? who.open : who.shut, at(11), y(0) + breath, 150 * scale, 141 * scale);
  const front = ctx.createLinearGradient(0, y(114), 0, y(140));
  front.addColorStop(0, ORANGE);
  front.addColorStop(1, RUST);
  ctx.fillStyle = front;
  ctx.beginPath();
  ctx.roundRect(left, y(114), 172 * scale, 60 * scale, 11 * scale);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.font = `600 ${13 * scale}px ${FONT}`;
  let label = name;
  while (label.length > 1 && ctx.measureText(label).width > 150 * scale) label = `${label.replace(/…$/, '').slice(0, -1)}…`;
  ctx.fillText(label, x, y(143));
  ctx.textAlign = 'left';
}

function backdrop(ctx: Ctx) {
  ctx.fillStyle = NIGHT;
  ctx.fillRect(0, 0, W, H);
  shape(ctx, '#28304c', [[0, 0], [620, 0], [250, 520], [0, 640]]);
  shape(ctx, '#1b2138', [[W, 700], [W, H], [300, H], [640, 1080]]);
}

function screen(ctx: Ctx, picture: Picture | null, t: number, speed: number) {
  if (!picture) return;
  const { width, height } = picture.canvas;
  const scale = Math.min(980 / width, 640 / height);
  const w = width * scale;
  const h = height * scale;
  const come = ease(t / 0.35);
  ctx.save();
  ctx.globalAlpha = come;
  ctx.translate(W / 2 + (1 - come) * 90, 770);
  ctx.rotate(-0.012);
  const [l, r, u, d] = [-w / 2, w / 2, -h / 2, h / 2];
  shape(ctx, ORANGE, [[l - 26, u + 92], [l - 18, u + 60], [l + 58, u - 28], [l + 84, u - 12], [l + 8, u + 92]]);
  shape(ctx, SNOW, [[l - 12, u - 6], [l + w * 0.4, u - 14], [r + 10, u - 9], [r + 14, d + 8], [l + w * 0.55, d + 14], [l - 9, d + 9]]);
  ctx.drawImage(picture.canvas, l, u, w, h);
  shape(ctx, ORANGE, [[r - 92, u - 18], [r + 30, u - 46], [r + 36, u + 82]]);
  shape(ctx, RUST, [[r + 30, u - 46], [r + 36, u + 82], [r - 8, u + 14]]);
  if (speed > 1.5) {
    shape(ctx, AMBER, [[l + 18, d - 74], [l + 176, d - 80], [l + 170, d - 14], [l + 24, d - 18]]);
    shape(ctx, NIGHT, [[l + 38, d - 62], [l + 58, d - 47], [l + 38, d - 32]]);
    shape(ctx, NIGHT, [[l + 58, d - 62], [l + 78, d - 47], [l + 58, d - 32]]);
    ctx.fillStyle = NIGHT;
    ctx.font = `800 36px ${FONT}`;
    ctx.fillText(`${Math.round(speed)}x`, l + 92, d - 34);
  }
  ctx.restore();
}

const stamp = new Intl.DateTimeFormat('en', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

function paint(ctx: Ctx, shot: Shot, picture: Picture | null, t: number, birds: Cast, nest: string) {
  backdrop(ctx);
  if (shot.kind === 'hook') {
    if (picture) {
      const { width, height } = picture.canvas;
      const zoom = Math.max(W / width, H / height) * (1 + 0.04 * (t / shot.seconds));
      ctx.globalAlpha = 0.3;
      ctx.drawImage(picture.canvas, (W - width * zoom) / 2, (H - height * zoom) / 2, width * zoom, height * zoom);
      ctx.globalAlpha = 1;
    }
    shape(ctx, AMBER, [[70, 300], [250, 282], [262, 300], [82, 316]]);
    write(ctx, shot.text, 70, 760, 940, 104, 5);
    perch(ctx, birds.angry, 800, 2.7, nest, t, t < 1.6);
  } else if (shot.kind === 'work') {
    const speed = (shot.to - shot.from) / shot.seconds;
    screen(ctx, picture, t, speed);
    // Nothing was said about it, so what happened gets the big letters.
    const words = shot.captions.length ? shot.captions : [shot.evidence || nest];
    const i = Math.min(words.length - 1, Math.floor((t / shot.seconds) * words.length));
    const since = t - (i * shot.seconds) / words.length;
    ctx.globalAlpha = ease(since / 0.25);
    write(ctx, words[i]!, 60, 398 + (1 - ease(since / 0.25)) * 16, 960, 62, 4);
    ctx.globalAlpha = 1;
    if (shot.captions.length && shot.evidence) write(ctx, shot.evidence, 60, 1236, 560, 44, 2, AMBER);
    ctx.font = `600 32px ${FONT}`;
    ctx.fillStyle = '#b9bfd3';
    ctx.fillText(stamp.format(new Date(shot.at)), 60, 1290);
    perch(ctx, speed > 1.5 ? birds.calm : birds.happy, 850, 1.75, nest, t, shot.captions.length > 0 && since < 1.2);
  } else {
    ctx.textAlign = 'center';
    write(ctx, shot.project, W / 2, 420, 940, 120, 2);
    ctx.font = `600 44px ${FONT}`;
    ctx.fillStyle = AMBER;
    ctx.fillText(shot.text, W / 2, 510);
    ctx.font = `600 32px ${FONT}`;
    ctx.fillStyle = '#b9bfd3';
    ctx.fillText('Filmed by Chirp while it was being built', W / 2, 572);
    ctx.textAlign = 'left';
    perch(ctx, birds.happy, W / 2, 3.6, nest, t, false);
  }
}

/** Cuts the clips into one upright video. Works through the pictures as fast as the computer can, not in real time. */
export async function film(job: Extract<StudioJob, { do: 'film' }>, progress: (part: number) => void): Promise<Footage> {
  const canvas = new OffscreenCanvas(W, H);
  const ctx = canvas.getContext('2d')!;
  const birds = await cast();
  const inputs = job.clips.map((bytes) => new Input({ formats: ALL_FORMATS, source: new BlobSource(new Blob([new Uint8Array(bytes)])) }));
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  const codec = (await canEncodeVideo('avc', { width: W, height: H })) ? 'avc' : 'vp9';
  const source = new CanvasSource(canvas, { codec, bitrate: 7_000_000, keyFrameInterval: 2 });
  output.addVideoTrack(source, { frameRate: FPS });
  await output.start();

  const total = job.shots.reduce((n, s) => n + Math.round(s.seconds * FPS), 0);
  let frame = 0;
  let poster = '';
  for (const shot of job.shots) {
    const frames = Math.round(shot.seconds * FPS);
    let pictures: AsyncGenerator<Picture | null> | null = null;
    if (shot.kind !== 'end') {
      const track = await inputs[shot.clip]!.getPrimaryVideoTrack();
      if (!track) throw new Error('a clip has no picture');
      const span = shot.to - shot.from;
      const times = Array.from({ length: frames }, (_, i) => shot.from + (span * i) / frames);
      pictures = new CanvasSink(track, { poolSize: 2 }).canvasesAtTimestamps(times);
    }
    let last: Picture | null = null;
    for (let i = 0; i < frames; i++) {
      last = (await pictures?.next())?.value ?? last;
      ctx.globalAlpha = 1;
      paint(ctx, shot, last, i / FPS, birds, job.nest);
      if (job.sample) {
        ctx.font = `600 26px ${FONT}`;
        ctx.fillStyle = '#b9bfd3';
        ctx.fillText('Preview: some words are made up', 60, 60);
      }
      if (!poster && i === Math.round(frames / 2)) {
        const small = new OffscreenCanvas(432, 540);
        small.getContext('2d')!.drawImage(canvas, 0, 0, 432, 540);
        poster = await toDataUrl(small);
      }
      await source.add(frame / FPS, 1 / FPS);
      if (++frame % 10 === 0) progress(frame / total);
    }
    await pictures?.return(undefined);
  }
  await output.finalize();
  for (const input of inputs) input.dispose();
  return { bytes: new Uint8Array(output.target.buffer!), poster, seconds: frame / FPS };
}
