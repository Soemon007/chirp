/** Sarvam takes clips of up to 30 seconds. */
export const MAX_SECONDS = 29;
const RATE = 16_000;

/** Records one answer. The sound stays in memory and is dropped as soon as it has been handed over. */
export class Recorder {
  private readonly chunks: Blob[] = [];
  private readonly started = performance.now();
  private readonly levels: Uint8Array<ArrayBuffer>;

  private constructor(private readonly stream: MediaStream, private readonly media: MediaRecorder, private readonly audio: AudioContext, private readonly analyser: AnalyserNode) {
    this.levels = new Uint8Array(analyser.fftSize);
    media.ondataavailable = (e) => { if (e.data.size) this.chunks.push(e.data); };
    media.start(250);
  }

  static async start(): Promise<Recorder> {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    const audio = new AudioContext();
    const analyser = audio.createAnalyser();
    analyser.fftSize = 1024;
    audio.createMediaStreamSource(stream).connect(analyser);
    return new Recorder(stream, new MediaRecorder(stream), audio, analyser);
  }

  get seconds() { return (performance.now() - this.started) / 1000; }

  /** How loud it is right now, 0 to 1. */
  level(): number {
    this.analyser.getByteTimeDomainData(this.levels);
    let sum = 0;
    for (const v of this.levels) sum += ((v - 128) / 128) ** 2;
    return Math.min(1, Math.sqrt(sum / this.levels.length) * 5);
  }

  cancel() {
    this.media.onstop = null;
    if (this.media.state !== 'inactive') this.media.stop();
    this.release();
  }

  /** The clip as 16 kHz mono WAV, which every speech service reads the same way. */
  async stop(): Promise<Uint8Array> {
    await new Promise<void>((done) => {
      this.media.onstop = () => done();
      if (this.media.state === 'inactive') done(); else this.media.stop();
    });
    this.release();
    const bytes = await new Blob(this.chunks, { type: this.media.mimeType }).arrayBuffer();
    const sound = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes);
    const length = Math.min(Math.ceil(sound.duration * RATE), 30 * RATE - 1);
    const offline = new OfflineAudioContext(1, Math.max(1, length), RATE);
    const source = offline.createBufferSource();
    source.buffer = sound;
    source.connect(offline.destination);
    source.start();
    return wav((await offline.startRendering()).getChannelData(0));
  }

  private release() {
    for (const t of this.stream.getTracks()) t.stop();
    void this.audio.close();
  }
}

export function wav(samples: Float32Array, rate = RATE): Uint8Array {
  const out = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const ascii = (at: number, s: string) => { for (let i = 0; i < s.length; i++) out.setUint8(at + i, s.charCodeAt(i)); };
  ascii(0, 'RIFF'); out.setUint32(4, 36 + samples.length * 2, true); ascii(8, 'WAVEfmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, rate, true); out.setUint32(28, rate * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
  ascii(36, 'data'); out.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 0x7fff, true));
  return new Uint8Array(out.buffer);
}
