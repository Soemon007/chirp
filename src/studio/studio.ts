import { BufferTarget, EncodedPacket, EncodedVideoPacketSource, Mp4OutputFormat, Output, type VideoCodec } from 'mediabunny';
import type { Footage, StudioJob } from '../shared/studio';
import { film } from './film';
import { Ring, type Cut } from './ring';
import { toDataUrl } from './still';
import { assembleNarration, probeMedia, renderStory } from './story';
import type { CaptureRegion, Region } from '../video/types';

/** Runs in a window nobody sees. It keeps the last moments of the screen in memory, and only makes a video of it when told to. */
const FPS = 12;
const KEY_EVERY_MS = 2000;
const WIDTH = 1600;
const HEIGHT = 1200;
const POSTER = 480;

interface Snapshot { cuts: Cut[]; poster: string; format: { codec: VideoCodec; config: VideoDecoderConfig } }

const ring = new Ring(30_000);
const still = new OffscreenCanvas(POSTER, 1);
let live: { track: MediaStreamTrack; encoder: VideoEncoder; cropped: OffscreenCanvas | null } | null = null;
let format: { codec: VideoCodec; config: VideoDecoderConfig } | null = null;
let held: Snapshot | null = null;
let generation = 0;
let forceKey = false;
let heartbeat: ReturnType<typeof setInterval> | undefined;
const storyJobs = new Map<number, AbortController>();

function area(rect: Region, width: number, height: number) {
  const x = Math.ceil(rect.x * width), y = Math.ceil(rect.y * height);
  return { x, y, width: (Math.floor((rect.x + rect.width) * width) - x) & ~1,
    height: (Math.floor((rect.y + rect.height) * height) - y) & ~1 };
}

const CODECS: [VideoCodec, string][] = [['avc', 'avc1.640028'], ['avc', 'avc1.42e028'], ['vp9', 'vp09.00.40.08']];

async function choose(width: number, height: number): Promise<[VideoCodec, VideoEncoderConfig]> {
  for (const [codec, name] of CODECS) {
    const config: VideoEncoderConfig = { codec: name, width, height, bitrate: 4_000_000, framerate: FPS, latencyMode: 'realtime', ...(codec === 'avc' ? { avc: { format: 'avc' } } : {}) };
    if ((await VideoEncoder.isConfigSupported(config).catch(() => null))?.supported) return [codec, config];
  }
  throw new Error('no video encoder');
}

function stop() {
  generation++;
  clearInterval(heartbeat);
  heartbeat = undefined;
  const was = live;
  live = null;
  was?.track.stop();
  if (was?.encoder.state !== 'closed') was?.encoder.close();
  ring.clear();
  format = null;
  held = null;
  forceKey = false;
}

/** Called from the main process, because a page needs a user gesture to look at the screen. */
window.startReplay = async (region?: CaptureRegion) => {
  stop();
  const request = generation;
  const stream = await navigator.mediaDevices.getDisplayMedia({ audio: false, video: { width: { max: WIDTH }, height: { max: HEIGHT }, frameRate: { max: FPS } } });
  const track = stream.getVideoTracks()[0]!;
  if (generation !== request) { track.stop(); return; }
  const cropped = region ? new OffscreenCanvas(2, 2) : null;
  let codec: VideoCodec = 'avc';
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      if (live?.encoder !== encoder) return;
      if (meta?.decoderConfig) format = { codec, config: meta.decoderConfig };
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      ring.push({ key: chunk.type === 'key', at: chunk.timestamp / 1000, data });
    },
    error: () => { if (live?.encoder === encoder) { stop(); window.studio.tell({ is: 'ended' }); } },
  });
  const mine = (live = { track, encoder, cropped });
  track.onended = () => { if (live === mine) { stop(); window.studio.tell({ is: 'ended' }); } };
  if (region) track.onmute = track.onended;
  void (async () => {
    const frames = new MediaStreamTrackProcessor({ track }).readable.getReader();
    let size = '';
    let last = -Infinity;
    let key = -Infinity;
    if (cropped) {
      // A static Chromium window can stop yielding frames. Keep its last permitted picture
      // available while the source stays live, including a fresh keyframe at a clip command.
      heartbeat = setInterval(() => {
        const now = performance.now();
        if (live !== mine || track.muted || encoder.state !== 'configured' || encoder.encodeQueueSize > 2 || now - last < 170) return;
        const keyFrame = forceKey || now - key >= KEY_EVERY_MS;
        if (keyFrame) { key = now; forceKey = false; }
        last = now;
        const frame = new VideoFrame(cropped, { timestamp: Math.round(now * 1000) });
        try { encoder.encode(frame, { keyFrame }); }
        finally { frame.close(); }
      }, 100);
    }
    for (;;) {
      const { value: frame, done } = await frames.read();
      if (done || live !== mine) { frame?.close(); return; }
      const now = performance.now();
      // Encoders want even sizes. Falling behind, it is better to miss a picture than to queue them.
      const width = frame.displayWidth & ~1;
      const height = frame.displayHeight & ~1;
      if (now - last < 1000 / FPS - 8 || encoder.encodeQueueSize > 2 || !width || !height) { frame.close(); continue; }
      const rect = region ? area(region.crop, width, height) : { x: 0, y: 0, width, height };
      if (rect.width < 2 || rect.height < 2 || (region && size && size !== `${width}x${height}`)) {
        frame.close(); stop(); window.studio.tell({ is: 'ended' }); return;
      }
      if (size !== `${width}x${height}`) {
        // Another resolution is another video; the old half minute cannot be joined to it.
        size = `${width}x${height}`;
        const [name, config] = await choose(rect.width, rect.height).catch(() => [codec, null] as const);
        if (live !== mine) { frame.close(); return; }
        if (!config) { frame.close(); stop(); window.studio.tell({ is: 'ended' }); return; }
        ring.clear();
        codec = name;
        encoder.configure(config);
        key = -Infinity;
        if (cropped) { cropped.width = rect.width; cropped.height = rect.height; }
      }
      last = now;
      const keyFrame = forceKey || now - key >= KEY_EVERY_MS;
      if (keyFrame) { key = now; forceKey = false; }
      if (cropped) {
        const context = cropped.getContext('2d')!;
        context.drawImage(frame, rect.x, rect.y, rect.width, rect.height, 0, 0, rect.width, rect.height);
        if (region?.mask) {
          const mask = region.mask;
          const x = Math.floor(mask.x * width), y = Math.floor(mask.y * height);
          context.fillStyle = '#101418';
          context.fillRect(x - rect.x, y - rect.y, Math.ceil((mask.x + mask.width) * width) - x,
            Math.ceil((mask.y + mask.height) * height) - y);
        }
      }
      if (keyFrame || cropped) {
        const posterHeight = Math.max(1, Math.round(POSTER * rect.height / rect.width));
        if (still.height !== posterHeight) still.height = posterHeight;
        still.getContext('2d')!.drawImage(cropped ?? frame, 0, 0, still.width, still.height);
      }
      const timestamp = Math.round(now * 1000);
      const timed = cropped ? new VideoFrame(cropped, { timestamp }) : new VideoFrame(frame, { timestamp,
        visibleRect: { x: frame.visibleRect!.x, y: frame.visibleRect!.y, width: Math.min(width, frame.visibleRect!.width & ~1), height: Math.min(height, frame.visibleRect!.height & ~1) }, displayWidth: width, displayHeight: height });
      encoder.encode(timed, { keyFrame });
      timed.close();
      frame.close();
    }
  })().catch(() => { if (live === mine) { stop(); window.studio.tell({ is: 'ended' }); } });
};

async function snapshot(from?: number, until?: number): Promise<Snapshot | null> {
  const current = live;
  if (!current || current.encoder.state !== 'configured') return null;
  await current.encoder.flush().catch(() => {});
  if (live !== current) return null;
  const cuts = from === undefined ? ring.cut(performance.now()) : ring.recorded(from, until ?? performance.now());
  return cuts.length && format ? { cuts, format, poster: await toDataUrl(still) } : null;
}

async function save(fromHeld: boolean): Promise<Footage | null> {
  const shot = (fromHeld && held) || (await snapshot());
  if (fromHeld) held = null;
  return mux(shot);
}

async function mux(shot: Snapshot | null): Promise<Footage | null> {
  if (!shot) return null;
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  const source = new EncodedVideoPacketSource(shot.format.codec);
  output.addVideoTrack(source);
  await output.start();
  const meta = { decoderConfig: shot.format.config };
  for (const c of shot.cuts) await source.add(new EncodedPacket(c.data, c.key ? 'key' : 'delta', c.at, c.duration), meta);
  await output.finalize();
  const end = shot.cuts.at(-1)!;
  return { bytes: new Uint8Array(output.target.buffer!), poster: shot.poster, seconds: end.at + end.duration };
}

async function stillFrame(posterOnly: boolean): Promise<Footage | null> {
  const current = live;
  if (!current || !format || current.encoder.state !== 'configured') return null;
  const poster = await toDataUrl(still);
  const full = current.cropped ?? still;
  const bytes = posterOnly ? new Uint8Array() : new Uint8Array(await (await full.convertToBlob({ type: 'image/jpeg', quality: 0.9 })).arrayBuffer());
  if (live !== current) return null;
  return { bytes, poster, seconds: 0 };
}

async function record(seconds: number): Promise<Footage | null> {
  const current = live;
  if (!current || !format) return null;
  const from = performance.now();
  forceKey = true;
  await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
  if (live !== current) return null;
  return mux(await snapshot(from, from + seconds * 1000));
}

async function work(id: number, job: () => Promise<Footage | null>) {
  try {
    window.studio.tell({ is: 'done', id, footage: await job() });
  } catch (e) {
    window.studio.tell({ is: 'failed', id, reason: String(e) });
  }
}

window.studio.onJob((job: StudioJob) => {
  if (job.do === 'stop') stop();
  else if (job.do === 'keep') ring.keepMs = job.seconds * 1000;
  else if (job.do === 'hold') void snapshot().then((s) => { held = s ?? held; });
  else if (job.do === 'save') void work(job.id, () => save(job.held));
  else if (job.do === 'still') void work(job.id, () => stillFrame(job.posterOnly));
  else if (job.do === 'record') void work(job.id, () => record(job.seconds));
  else if (job.do === 'probe') void work(job.id, () => probeMedia(job.bytes, job.mime));
  else if (job.do === 'assemble') void work(job.id, () => assembleNarration(job.parts));
  else if (job.do === 'cancel') storyJobs.get(job.id)?.abort();
  else if (job.do === 'story') {
    const controller = new AbortController();
    storyJobs.set(job.id, controller);
    void work(job.id, () => renderStory(job.edit, controller.signal,
      (part) => window.studio.tell({ is: 'progress', id: job.id, part }))).finally(() => storyJobs.delete(job.id));
  } else void work(job.id, () => film(job, (part) => window.studio.tell({ is: 'progress', id: job.id, part })));
});
