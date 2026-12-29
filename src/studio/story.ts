import {
  ALL_FORMATS, AudioBufferSource, AudioSampleSink, BlobSource, BufferTarget, CanvasSink, CanvasSource, Input, Mp4OutputFormat,
  Output, canEncodeAudio, canEncodeVideo,
} from 'mediabunny';
import type { Footage } from '../shared/studio';
import type { AudioPart, SpokenWord, StoryRender } from '../video/types';
import { spokenLine, videoFormats } from '../video/types';
import { captionCueBreaks, compactSpeech, pcmWav, storyFps, storySampleRate, storySamplesPerFrame } from '../video/pacing';
import { compileTimeline, mixShutter, sourceTime } from '../video/timeline';
import { openingTitle, storyStyle } from '../video/storyboard';
import { face, lines, paintScene } from './creator-scenes';
import { landscapeCaption, paintLandscape } from './landscape-scene';
import { toDataUrl } from './still';

const FPS = storyFps;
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

export async function probeMedia(bytes: Uint8Array, mime: string, final = false): Promise<Footage> {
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
    if (final) {
      if (!(await frames.getCanvas(first + Math.max(0, seconds - 0.15)))) throw new Error('The last video frames could not be decoded.');
      if (audio) {
        const sink = new AudioSampleSink(audio);
        const sample = await sink.getSample((await audio.getFirstTimestamp()) + seconds / 2);
        if (!sample) throw new Error('The audio stream could not be decoded.');
        sample.close();
      }
    }
    return { bytes: new Uint8Array(), poster: await toDataUrl(small), seconds, width: picture.canvas.width, height: picture.canvas.height, audio: !!audio };
  } finally { input.dispose(); }
}

function captions(ctx: OffscreenCanvasRenderingContext2D, value: string, breaks: ReadonlySet<number>, wide: boolean) {
  face(ctx, wide ? landscapeCaption.size : 52);
  const width = wide ? landscapeCaption.width - 2 * landscapeCaption.inset : 818;
  const groups: string[] = [];
  const words = value.trim().split(/\s+/u);
  for (let i = 0; i < words.length;) {
    const first = i;
    let group = '';
    while (i < words.length && i - first < (wide ? 9 : 6)) {
      if (i > first && breaks.has(i)) break;
      const next = group ? group + ' ' + words[i]! : words[i]!;
      if (group && lines(ctx, next, width).length > 2) break;
      group = next;
      i++;
    }
    groups.push(group);
  }
  return groups;
}

function captionEnds(groups: string[], words: SpokenWord[], duration: number) {
  let index = 0;
  return groups.map((group) => {
    index += group.split(/\s+/u).length;
    return words[index]?.start ?? duration;
  });
}

/** Trim each take before inserting the intentional pauses. The returned WAV is the edit's clock. */
export async function assembleNarration(parts: AudioPart[][]): Promise<Footage> {
  const context = new OfflineAudioContext(1, 1, storySampleRate);
  const sections: { audio: Float32Array; start: number }[] = [];
  const frames: number[] = [], speechEnds: number[] = [];
  const pausesMs: number[][] = [];
  let cursor = 0;
  for (const beat of parts) {
    const start = cursor;
    let speechEnd = start;
    const holds: number[] = [];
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
      holds.push((cursor - speechEnd) / storySampleRate * 1000);
    }
    const count = Math.max(1, Math.ceil((cursor - start) / storySamplesPerFrame));
    speechEnds.push((speechEnd - start) / storySampleRate);
    frames.push(count);
    cursor = start + count * storySamplesPerFrame;
    if (holds.length) holds[holds.length - 1] = (cursor - speechEnd) / storySampleRate * 1000;
    pausesMs.push(holds.map((ms) => Math.round(ms)));
    if (cursor > 90 * storySampleRate) throw new Error('Keep the total timeline under 90 seconds.');
  }
  const samples = new Int16Array(cursor);
  for (const { audio, start } of sections) for (let i = 0; i < audio.length; i++) samples[start + i] = Math.round(audio[i]! * 32767);
  return { bytes: pcmWav(samples), poster: '', seconds: cursor / storySampleRate, storyAudio: { frames, speechEnds, pausesMs } };
}

async function mediaFrames(media: RenderShotMedia | undefined, times: number[]) {
  const still = media?.kind === 'still' ? await bitmap(media.bytes, media.mime) : null;
  const input = media?.kind === 'clip' ? makeInput(media.bytes) : null;
  try {
    const track = await input?.getPrimaryVideoTrack();
    if (input && !track) throw new Error('The selected shot has no video track.');
    const first = await track?.getFirstTimestamp() ?? 0;
    const frames = track ? new CanvasSink(track, { poolSize: 2 }).canvasesAtTimestamps(times.map((time) => first + time)) : undefined;
    let last: OffscreenCanvas | HTMLCanvasElement | null = null;
    return {
      async next() {
        const next = (await frames?.next())?.value;
        if (next) last = next.canvas;
        const image = still ?? last;
        return image ? { image, width: image.width, height: image.height } : undefined;
      },
      async close() {
        try { await frames?.return(undefined); }
        finally { releaseImage(still); input?.dispose(); }
      },
    };
  } catch (error) {
    releaseImage(still);
    input?.dispose();
    throw error;
  }
}

type RenderShotMedia = NonNullable<StoryRender['shots'][number]['visuals'][number]['media']>;

/** Encodes at preview or export size. Only the clean narration and compiled effects enter the mix. */
export async function renderStory(edit: StoryRender, signal: AbortSignal, progress: (part: number) => void): Promise<Footage> {
  const target = videoFormats[edit.format];
  const scale = edit.preview ? 2 / 3 : 1;
  const width = target.width * scale, height = target.height * scale;
  const wide = edit.format === 'landscape_16_9';
  const paint = wide ? paintLandscape : paintScene;
  const style = storyStyle(edit.style);
  style.reducedMotion ||= matchMedia('(prefers-reduced-motion: reduce)').matches;
  const timeline = compileTimeline({ ...edit, style });
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', { alpha: false })!;
  ctx.scale(scale, scale);
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  const codec = await canEncodeVideo('avc', { width, height }) ? 'avc' : 'vp9';
  const video = new CanvasSource(canvas, { codec, bitrate: edit.preview ? 2_500_000 : 5_000_000, keyFrameInterval: 2 });
  output.addVideoTrack(video, { frameRate: FPS });
  const hasAudio = !!edit.audio || timeline.effects.some((effect) => effect.gain > 0);
  const opening = openingTitle(edit.opening, edit.title);
  const config = { sampleRate: storySampleRate, numberOfChannels: 1, bitrate: 128000 };
  const audio = hasAudio ? new AudioBufferSource({ codec: await canEncodeAudio('aac', config) ? 'aac' : 'opus', bitrate: config.bitrate }) : undefined;
  if (audio) output.addAudioTrack(audio);
  let frame = 0, poster = '';
  signal.throwIfAborted();
  await output.start();
  try {
    if (audio) {
      const context = new OfflineAudioContext(1, 1, storySampleRate);
      const mix = context.createBuffer(1, timeline.frames * storySamplesPerFrame, storySampleRate);
      const samples = mix.getChannelData(0);
      if (edit.audio) {
        const clean = await context.decodeAudioData(new Uint8Array(edit.audio.bytes).buffer);
        samples.set(clean.getChannelData(0).subarray(0, samples.length));
      }
      mixShutter(samples, timeline.effects);
      signal.throwIfAborted();
      await audio.add(mix);
      audio.close();
    }
    for (const beat of timeline.beats) {
      const count = beat.to - beat.from;
      const boundaries = captionCueBreaks(beat.words, beat.scenes.flatMap((scene) => scene.visual?.reveal?.outcome && scene.cue ?
        [scene.from + scene.cue.frame] : []));
      const groups = captions(ctx, spokenLine(beat.shot.beat), boundaries, wide);
      const ends = beat.captionsAligned ? captionEnds(groups, beat.words, count / FPS) : null;
      for (const scene of beat.scenes) {
        signal.throwIfAborted();
        const length = scene.to - scene.from;
        const times = Array.from({ length }, (_, i) => sourceTime(scene, i));
        const main = await mediaFrames(scene.visual?.media, times);
        let inset: Awaited<ReturnType<typeof mediaFrames>> | undefined;
        try {
          if (scene.visual?.facecam) {
            const facecamSeconds = scene.visual.facecam.seconds ?? 0;
            inset = await mediaFrames(scene.visual.facecam, times.map((_, i) => Math.min(Math.max(0, facecamSeconds - 1 / FPS), i / FPS)));
          }
          let page = 0;
          for (let i = 0; i < length; i++) {
            signal.throwIfAborted();
            const local = scene.from + i;
            if (ends) {
              while (page < groups.length - 1 && local / FPS >= ends[page]!) page++;
            } else {
              page = Math.min(groups.length - 1, Math.floor(local / Math.max(1, beat.speechFrames) * groups.length));
            }
            const awaitingResult = scene.visual?.reveal?.outcome && scene.cue && i < scene.cue.frame;
            paint(ctx, { scene, frame, sceneFrame: i, sample: edit.sample, opening, style,
              picture: await main.next(), facecam: await inset?.next(), caption: groups[page] ?? '',
              diagram: count >= FPS * 2 ? beat.shot.beat.diagram : undefined,
              metrics: awaitingResult ? [] : beat.metrics.filter((item) => local >= item.frame).map((item) => item.metric),
              metricSlots: beat.metrics.length, openingBeat: beat.from === 0,
              closing: beat.shot.beat.role === 'reflection' });
            if (!poster && frame === 0) poster = await toDataUrl(canvas);
            await video.add(frame / FPS, 1 / FPS);
            if (++frame % 30 === 0) progress(frame / timeline.frames);
          }
        } finally {
          await Promise.all([main.close(), inset?.close()]);
        }
      }
    }
    video.close();
    await output.finalize();
    signal.throwIfAborted();
    const bytes = new Uint8Array(output.target.buffer!);
    const verified = await probeMedia(bytes, 'video/mp4', true);
    if (verified.width !== width || verified.height !== height || verified.audio !== hasAudio || Math.abs(verified.seconds - timeline.frames / FPS) > 0.2) {
      throw new Error('The rendered MP4 did not pass its playback checks.');
    }
    return { ...verified, bytes, poster: poster || verified.poster, syncedReveals: timeline.syncedReveals, diagnostics: timeline.diagnostics };
  } catch (error) {
    if (output.state !== 'finalized') await output.cancel().catch(() => {});
    throw error;
  }
}
