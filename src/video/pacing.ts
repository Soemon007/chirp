export const creatorSpeed = 1.5;
export const storyFps = 30;
export const storySampleRate = 48000;
export const storySamplesPerFrame = storySampleRate / storyFps;
type Word = { text: string; start: number; end: number };

/** Cut quiet padding and long gaps, retaining the original coordinates for word timing. */
export function compactSpeech(samples: Float32Array, rate: number, naturalGapMs = 140) {
  const window = Math.max(1, Math.round(rate * 0.01));
  const active: { start: number; end: number }[] = [];
  for (let start = 0; start < samples.length; start += window) {
    const end = Math.min(samples.length, start + window);
    let energy = 0;
    for (let i = start; i < end; i++) energy += samples[i]! ** 2;
    if (energy / (end - start) < 0.002 ** 2) continue;
    const last = active.at(-1);
    if (last && start - last.end <= rate * naturalGapMs / 1000) last.end = end;
    else active.push({ start, end });
  }
  if (!active.length) throw new Error('This narration has no audible speech.');
  const margin = Math.round(rate * 0.035);
  let length = 0;
  const spans = active.map(({ start, end }) => {
    const from = Math.max(0, start - margin), to = Math.min(samples.length, end + margin);
    const offset = length;
    length += to - from;
    return { from, to, offset };
  });
  const audio = new Float32Array(length);
  const fade = Math.max(1, Math.round(rate * 0.004));
  for (const { from, to, offset } of spans) for (let i = from; i < to; i++) {
    const gain = Math.min(1, (i - from) / fade, (to - 1 - i) / fade);
    audio[offset + i - from] = Math.max(-0.95, Math.min(0.95, samples[i]! * gain));
  }
  const time = (second: number) => {
    const point = second * rate;
    const span = spans.find((range) => point <= range.to);
    return span ? (span.offset + Math.max(0, point - span.from)) / rate : length / rate;
  };
  return { audio, time };
}

export function pcmWav(samples: Int16Array, rate = storySampleRate) {
  const bytes = new Uint8Array(44 + 2 * samples.length);
  const view = new DataView(bytes.buffer);
  const tag = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };
  tag(0, 'RIFF'); view.setUint32(4, bytes.length - 8, true); tag(8, 'WAVE'); tag(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  tag(36, 'data'); view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) view.setInt16(44 + i * 2, samples[i]!, true);
  return bytes;
}

/** Slice the assembled PCM WAV only at beat boundaries when the REST clip limit requires it. */
export function alignmentClips(bytes: Uint8Array, frameCounts: number[]) {
  if (frameCounts.some((frames) => frames > 29 * storyFps)) return [];
  if (frameCounts.reduce((total, frames) => total + frames, 0) <= 29 * storyFps) return [{ bytes, offset: 0 }];
  const clips: { bytes: Uint8Array; offset: number }[] = [];
  let offset = 0, count = 0;
  const flush = () => {
    const start = 44 + offset * storySamplesPerFrame * 2;
    const length = count * storySamplesPerFrame;
    const payload = bytes.slice(start, start + length * 2);
    clips.push({ bytes: pcmWav(new Int16Array(payload.buffer)), offset: offset / storyFps });
    offset += count;
    count = 0;
  };
  for (const frames of frameCounts) {
    if (count + frames > 29 * storyFps) flush();
    count += frames;
  }
  if (count) flush();
  return clips;
}

const numberWords = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const hindiNumbers = ['शून्य', 'एक', 'दो', 'तीन', 'चार', 'पाँच', 'छह', 'सात', 'आठ', 'नौ', 'दस'];
export const normalizeTimingWord = (word: string) => {
  const token = word.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}.]/gu, '').replace(/^\.|\.$/gu, '')
    .replace(/[०-९]/gu, (digit) => String(digit.charCodeAt(0) - 0x966));
  const numeral = Math.max(numberWords.indexOf(token), hindiNumbers.indexOf(token));
  return numeral >= 0 ? String(numeral) : token;
};

export function captionWordsMatch(script: string, words: Word[], duration: number) {
  if (!words.length || words.at(-1)!.end > duration + 0.12) return false;
  const tokens = script.trim().split(/\s+/u).map(normalizeTimingWord);
  return tokens.length === words.length && tokens.every((token, index) => token === normalizeTimingWord(words[index]!.text));
}

export function captionCueBreaks(words: Word[], frames: number[]) {
  const wanted = new Set(frames);
  return new Set(words.flatMap((word, index) => wanted.has(Math.ceil(word.start * storyFps - 1e-7)) ? [index] : []));
}

export function revealFrame(phrases: string[], words: Word[], fps: number, duration: number): number | undefined {
  const tokens = words.map(({ text }) => normalizeTimingWord(text));
  for (const phrase of phrases) {
    const cue = phrase.trim().split(/\s+/u).map(normalizeTimingWord).filter(Boolean);
    if (!cue.length) continue;
    const hits = tokens.flatMap((_, i) => cue.every((token, j) => tokens[i + j] === token) ? [i] : []);
    if (hits.length !== 1) continue;
    const word = words[hits[0]!]!;
    if (word.end > word.start && word.start >= 0 && word.end <= duration + 0.05) return Math.ceil(word.start * fps - 1e-7);
  }
}

export function clipTime(frame: number, fps: number, span: number, cue?: { frame: number; at: number }) {
  const at = cue ? cue.at + (frame - cue.frame) * creatorSpeed / fps : frame * creatorSpeed / fps;
  return Math.max(0, Math.min(span, at));
}
