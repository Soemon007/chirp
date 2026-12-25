import { BufferTarget, EncodedPacket, EncodedVideoPacketSource, Mp4OutputFormat, Output, type VideoCodec } from 'mediabunny';
import type { Footage, StudioJob } from '../shared/studio';
import { film } from './film';
import { Ring, type Cut } from './ring';
import { toDataUrl } from './still';

/** Runs in a window nobody sees. It keeps the last moments of the screen in memory, and only makes a video of it when told to. */
const FPS = 12;
const KEY_EVERY_MS = 2000;
const WIDTH = 1600;
const HEIGHT = 1200;
const POSTER = 480;

interface Snapshot { cuts: Cut[]; poster: string; format: { codec: VideoCodec; config: VideoDecoderConfig } }

const ring = new Ring(30_000);
const still = new OffscreenCanvas(POSTER, 1);
let live: { track: MediaStreamTrack; encoder: VideoEncoder } | null = null;
let format: { codec: VideoCodec; config: VideoDecoderConfig } | null = null;
let held: Snapshot | null = null;

const CODECS: [VideoCodec, string][] = [['avc', 'avc1.640028'], ['avc', 'avc1.42e028'], ['vp9', 'vp09.00.40.08']];

async function choose(width: number, height: number): Promise<[VideoCodec, VideoEncoderConfig]> {
  for (const [codec, name] of CODECS) {
    const config: VideoEncoderConfig = { codec: name, width, height, bitrate: 4_000_000, framerate: FPS, latencyMode: 'realtime', ...(codec === 'avc' ? { avc: { format: 'avc' } } : {}) };
    if ((await VideoEncoder.isConfigSupported(config).catch(() => null))?.supported) return [codec, config];
  }
  throw new Error('no video encoder');
}

function stop() {
  const was = live;
  live = null;
  was?.track.stop();
  if (was?.encoder.state !== 'closed') was?.encoder.close();
  ring.clear();
  format = null;
  held = null;
}

/** Called from the main process, because a page needs a user gesture to look at the screen. */
window.startReplay = async () => {
  stop();
  const stream = await navigator.mediaDevices.getDisplayMedia({ audio: false, video: { width: { max: WIDTH }, height: { max: HEIGHT }, frameRate: { max: FPS } } });
  const track = stream.getVideoTracks()[0]!;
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
  const mine = (live = { track, encoder });
  track.onended = () => { if (live === mine) { stop(); window.studio.tell({ is: 'ended' }); } };
  void (async () => {
    const frames = new MediaStreamTrackProcessor({ track }).readable.getReader();
    let size = '';
    let last = -Infinity;
    let key = -Infinity;
    for (;;) {
      const { value: frame, done } = await frames.read();
      if (done || live !== mine) { frame?.close(); return; }
      const now = performance.now();
      // Encoders want even sizes. Falling behind, it is better to miss a picture than to queue them.
      const width = frame.displayWidth & ~1;
      const height = frame.displayHeight & ~1;
      if (now - last < 1000 / FPS - 8 || encoder.encodeQueueSize > 2 || !width || !height) { frame.close(); continue; }
      if (size !== `${width}x${height}`) {
        // Another resolution is another video; the old half minute cannot be joined to it.
        size = `${width}x${height}`;
        const [name, config] = await choose(width, height).catch(() => [codec, null] as const);
        if (live !== mine) { frame.close(); return; }
        if (!config) { frame.close(); stop(); window.studio.tell({ is: 'ended' }); return; }
        ring.clear();
        codec = name;
        encoder.configure(config);
        key = -Infinity;
      }
      last = now;
      const keyFrame = now - key >= KEY_EVERY_MS;
      if (keyFrame) {
        key = now;
        still.height = Math.round((POSTER * height) / width);
        still.getContext('2d')!.drawImage(frame, 0, 0, still.width, still.height);
      }
      const timed = new VideoFrame(frame, { timestamp: Math.round(now * 1000), visibleRect: { x: frame.visibleRect!.x, y: frame.visibleRect!.y, width: Math.min(width, frame.visibleRect!.width & ~1), height: Math.min(height, frame.visibleRect!.height & ~1) }, displayWidth: width, displayHeight: height });
      encoder.encode(timed, { keyFrame });
      timed.close();
      frame.close();
    }
  })().catch(() => { if (live === mine) { stop(); window.studio.tell({ is: 'ended' }); } });
};

async function snapshot(): Promise<Snapshot | null> {
  if (!live || live.encoder.state !== 'configured') return null;
  await live.encoder.flush().catch(() => {});
  const cuts = ring.cut(performance.now());
  return cuts.length && format ? { cuts, format, poster: await toDataUrl(still) } : null;
}

async function save(fromHeld: boolean): Promise<Footage | null> {
  const shot = (fromHeld && held) || (await snapshot());
  if (fromHeld) held = null;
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
  else void work(job.id, () => film(job, (part) => window.studio.tell({ is: 'progress', id: job.id, part })));
});
