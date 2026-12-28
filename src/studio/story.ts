import {
  ALL_FORMATS, AudioBufferSource, BlobSource, BufferTarget, CanvasSink, CanvasSource, Input, Mp4OutputFormat,
  Output, canEncodeAudio, canEncodeVideo,
} from 'mediabunny';
import type { Footage } from '../shared/studio';
import type { AudioPart, SpokenWord, StoryRender } from '../video/types';
import { spokenLine } from '../video/types';
import { clipTime, compactSpeech, creatorSpeed, pcmWav, revealFrame, storyFps, storySampleRate, storySamplesPerFrame } from '../video/pacing';
import { toDataUrl } from './still';

const FPS = storyFps;
const font = '-apple-system, "Segoe UI", "Nirmala UI", sans-serif';
const makeInput = (bytes: Uint8Array) => new Input({ formats: ALL_FORMATS, source: new BlobSource(new Blob([new Uint8Array(bytes)])) });

async function bitmap(bytes: Uint8Array, mime: string) {
  if (mime === 'image/svg+xml') {
    // Only the built-in sample panels use SVG. Chromium does not decode their Blob in createImageBitmap.
    const image = new Image();
    image.src = 'data:image/svg+xml,' + encodeURIComponent(new TextDecoder().decode(bytes));
    await image.decode();
    return image;
  }
  return createImageBitmap(new Blob([new Uint8Array(bytes)], { type: mime }));
}

function releaseImage(image: ImageBitmap | HTMLImageElement | null) {
  if (image instanceof ImageBitmap) image.close();
}

export async function probeMedia(bytes: Uint8Array, mime: string): Promise<Footage> {
  const small = new OffscreenCanvas(480, 1);
  const paint = (image: CanvasImageSource, width: number, height: number) => {
    small.height = Math.max(1, Math.round(480 * height / width));
    small.getContext('2d')!.drawImage(image, 0, 0, small.width, small.height);
  };
  if (mime.startsWith('image/')) {
    const image = await bitmap(bytes, mime);
    try {
      paint(image, image.width, image.height);
      return { bytes: new Uint8Array(), poster: await toDataUrl(small), seconds: 0, width: image.width, height: image.height };
    } finally { releaseImage(image); }
  }
  const input = makeInput(bytes);
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video) throw new Error('The clip has no video track.');
    const seconds = await input.computeDuration();
    if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 600) throw new Error('Use a clip under ten minutes.');
    const first = await video.getFirstTimestamp();
    const frames = new CanvasSink(video);
    const picture = await frames.getCanvas(first + Math.min(1, seconds / 3)) ?? await frames.getCanvas(first);
    if (!picture) throw new Error('No frame from the clip could be decoded.');
    paint(picture.canvas, picture.canvas.width, picture.canvas.height);
    const audio = await input.getPrimaryAudioTrack();
    if (audio && !(await audio.canDecode())) throw new Error('The audio track cannot be decoded.');
    return { bytes: new Uint8Array(), poster: await toDataUrl(small), seconds, width: picture.canvas.width, height: picture.canvas.height, audio: !!audio };
  } finally { input.dispose(); }
}

function lines(ctx: OffscreenCanvasRenderingContext2D, text: string, width: number): string[] {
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

function write(ctx: OffscreenCanvasRenderingContext2D, value: string, x: number, y: number, width: number, size: number,
  maximum: number, color: string) {
  ctx.font = `600 ${size}px ${font}`;
  ctx.fillStyle = color;
  const wrapped = lines(ctx, value, width);
  wrapped.slice(0, maximum).forEach((line, i) => {
    const clipped = i === maximum - 1 && wrapped.length > maximum;
    ctx.fillText(clipped ? line + '…' : line, x, y + size * 1.24 * i, width);
  });
}

function captions(ctx: OffscreenCanvasRenderingContext2D, value: string) {
  ctx.font = `600 52px ${font}`;
  const groups: string[] = [];
  const words = value.trim().split(/\s+/u);
  for (let i = 0; i < words.length;) {
    const first = i;
    let group = '';
    while (i < words.length && i - first < 6) {
      const next = group ? group + ' ' + words[i]! : words[i]!;
      if (group && lines(ctx, next, 866).length > 2) break;
      group = next;
      i++;
    }
    groups.push(group);
  }
  return groups;
}

/** Use word timestamps only when they line up with the approved spoken text. */
function captionEnds(groups: string[], words: SpokenWord[] | undefined, duration: number) {
  if (!words?.length || words.at(-1)!.end > duration + 0.12) return null;
  const normalize = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
  const script = groups.join(' ').split(/\s+/u).map(normalize);
  if (script.length !== words.length || script.some((word, index) => word !== normalize(words[index]!.text))) return null;
  let index = 0;
  return groups.map((group) => {
    index += group.split(/\s+/u).length;
    return words[index]?.start ?? duration;
  });
}

function drawMedia(ctx: OffscreenCanvasRenderingContext2D, image: CanvasImageSource, width: number, height: number) {
  const scale = Math.min(904 / width, 910 / height);
  const w = width * scale, h = height * scale;
  ctx.drawImage(image, (1080 - w) / 2, 810 - h / 2, w, h);
}

/** Trim each take before inserting the intentional pauses. The returned WAV is the edit's clock. */
export async function assembleNarration(parts: AudioPart[][]): Promise<Footage> {
  const context = new OfflineAudioContext(1, 1, storySampleRate);
  const sections: { audio: Float32Array; start: number }[] = [];
  const frames: number[] = [], speechEnds: number[] = [];
  let cursor = 0;
  for (const beat of parts) {
    const start = cursor;
    let speechEnd = start;
    for (const part of beat) {
      const decoded = await context.decodeAudioData(new Uint8Array(part.bytes).buffer);
      const mono = decoded.getChannelData(0).slice();
      for (let channel = 1; channel < decoded.numberOfChannels; channel++) {
        const other = decoded.getChannelData(channel);
        for (let i = 0; i < mono.length; i++) mono[i] = mono[i]! + (other[i]! - mono[i]!) / (channel + 1);
      }
      const { audio } = compactSpeech(mono, storySampleRate, 240);
      sections.push({ audio, start: cursor });
      speechEnd = cursor + audio.length;
      cursor = speechEnd + Math.round(storySampleRate * Math.min(500, Math.max(0, part.pauseAfterMs)) / 1000);
    }
    const count = Math.max(1, Math.ceil((cursor - start) / storySamplesPerFrame));
    speechEnds.push((speechEnd - start) / storySampleRate);
    frames.push(count);
    cursor = start + count * storySamplesPerFrame;
    if (cursor > 90 * storySampleRate) throw new Error('Keep the total timeline under 90 seconds.');
  }
  const samples = new Int16Array(cursor);
  for (const { audio, start } of sections) for (let i = 0; i < audio.length; i++) samples[start + i] = Math.round(audio[i]! * 32767);
  return { bytes: pcmWav(samples), poster: '', seconds: cursor / storySampleRate, storyAudio: { frames, speechEnds } };
}

/** Encodes one timeline at either output size. Source clips contribute pixels only. */
export async function renderStory(edit: StoryRender, signal: AbortSignal, progress: (part: number) => void): Promise<Footage> {
  const height = edit.height, width = height * 9 / 16;
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(width / 1080, height / 1920);
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  const codec = await canEncodeVideo('avc', { width, height }) ? 'avc' : 'vp9';
  const video = new CanvasSource(canvas, { codec, bitrate: height === 1920 ? 5_000_000 : 2_500_000, keyFrameInterval: 2 });
  output.addVideoTrack(video, { frameRate: FPS });
  const hasAudio = !!edit.audio;
  const counts = edit.audio?.frames ?? edit.shots.map((shot) => Math.ceil(FPS * Math.max(0.8, shot.beat.seconds / creatorSpeed)));
  const total = counts.reduce((sum, count) => sum + count, 0);
  if (total < 1 || total > 90 * FPS) throw new Error('Keep the total timeline between one and 90 seconds.');
  let audio: AudioBufferSource | undefined;
  if (hasAudio) {
    const config = { sampleRate: storySampleRate, numberOfChannels: 1, bitrate: 128000 };
    audio = new AudioBufferSource({ codec: await canEncodeAudio('aac', config) ? 'aac' : 'opus', bitrate: config.bitrate });
    output.addAudioTrack(audio);
  }
  let frame = 0, poster = '', syncedReveals = 0;
  signal.throwIfAborted();
  await output.start();
  try {
    if (audio && edit.audio) {
      const context = new OfflineAudioContext(1, 1, storySampleRate);
      const mix = await context.decodeAudioData(new Uint8Array(edit.audio.bytes).buffer);
      await audio.add(mix);
      audio.close();
    }
    for (const [index, shot] of edit.shots.entries()) {
      signal.throwIfAborted();
      const count = counts[index]!;
      const picture = shot.media?.kind === 'still' ? await bitmap(shot.media.bytes, shot.media.mime) : null;
      const input = shot.media?.kind === 'clip' ? makeInput(shot.media.bytes) : null;
      const track = await input?.getPrimaryVideoTrack();
      if (input && !track) { input.dispose(); throw new Error('The selected shot has no video track.'); }
      const start = track ? (await track.getFirstTimestamp()) + shot.beat.from : 0;
      const span = Math.max(0, shot.beat.to - shot.beat.from - 1 / FPS);
      const offset = frame / FPS, end = offset + count / FPS;
      const words = edit.audio?.words?.filter((word) => (word.start + word.end) / 2 >= offset && (word.start + word.end) / 2 < end)
        .map((word) => ({ ...word, start: Math.max(0, word.start - offset), end: Math.min(end, word.end) - offset }));
      const marker = shot.reveal;
      const markedFrame = marker && words && track && marker.at >= shot.beat.from && marker.at <= shot.beat.from + span
        ? revealFrame(marker.phrases, words, FPS, count / FPS) : undefined;
      const cue = marker && markedFrame !== undefined && markedFrame < count
        ? { frame: markedFrame, at: marker.at - shot.beat.from } : undefined;
      const metricFrame = shot.metric && words ? revealFrame([shot.metric.phrase], words, FPS, count / FPS) : undefined;
      if (cue || metricFrame !== undefined) syncedReveals++;
      const times = Array.from({ length: count }, (_, i) => start + clipTime(i, FPS, span, cue));
      const frames = track ? new CanvasSink(track, { poolSize: 2 }).canvasesAtTimestamps(times) : null;
      const groups = captions(ctx, spokenLine(shot.beat));
      const ends = captionEnds(groups, words, count / FPS);
      try {
        let last: OffscreenCanvas | HTMLCanvasElement | null = null;
        for (let i = 0; i < count; i++) {
          signal.throwIfAborted();
          const next = (await frames?.next())?.value;
          if (next) last = next.canvas;
          ctx.fillStyle = '#101418';
          ctx.fillRect(0, 0, 1080, 1920);
          if (edit.sample) write(ctx, 'SAMPLE PROJECT', 88, 155, 900, 32, 1, '#FFB547');
          write(ctx, index === 0 && i < FPS * 0.65 ? edit.title : shot.beat.label, 88, edit.sample ? 240 : 195, 890, 59, 2, '#FAF8F2');
          if (picture) drawMedia(ctx, picture, picture.width, picture.height);
          else if (last) drawMedia(ctx, last, last.width, last.height);
          else {
            ctx.fillStyle = '#1f272e';
            ctx.fillRect(88, 420, 904, 760);
            write(ctx, 'PROJECT EVIDENCE', 136, 565, 790, 34, 1, '#FFB547');
            write(ctx, shot.beat.line, 136, 700, 790, 61, 6, '#FAF8F2');
          }
          if (shot.media?.note) write(ctx, shot.media.note, 88, 1295, 890, 33, 1, '#FFB547');
          if (shot.metric && metricFrame !== undefined && i >= metricFrame) {
            ctx.fillStyle = '#1f272e';
            ctx.fillRect(88, 1130, 904, 115);
            write(ctx, shot.metric.label, 114, 1203, 850, 51, 1, '#FFB547');
          }
          ctx.fillStyle = '#1f272e';
          ctx.fillRect(88, 1345, 904, 166);
          const voicedFrames = edit.audio ? Math.ceil(edit.audio.speechEnds[index]! * FPS) : count;
          const timedPage = ends?.findIndex((end) => i / FPS < end);
          const page = timedPage === undefined ? Math.min(groups.length - 1, Math.floor(i / Math.max(1, voicedFrames) * groups.length))
            : timedPage < 0 ? groups.length - 1 : timedPage;
          write(ctx, groups[page] ?? '', 111, 1410, 866, 52, 2, '#FAF8F2');
          if (!poster && frame === 0) poster = await toDataUrl(canvas);
          await video.add(frame / FPS, 1 / FPS);
          if (++frame % 30 === 0) progress(frame / total);
        }
      } finally {
        await frames?.return(undefined);
        releaseImage(picture);
        input?.dispose();
      }
    }
    video.close();
    await output.finalize();
    signal.throwIfAborted();
    const bytes = new Uint8Array(output.target.buffer!);
    const verified = await probeMedia(bytes, 'video/mp4');
    if (verified.width !== width || verified.height !== height || verified.audio !== hasAudio || Math.abs(verified.seconds - total / FPS) > 0.2) {
      throw new Error('The rendered MP4 did not pass its playback checks.');
    }
    return { ...verified, bytes, poster: poster || verified.poster, syncedReveals };
  } catch (error) {
    if (output.state !== 'finalized') await output.cancel().catch(() => {});
    throw error;
  }
}
