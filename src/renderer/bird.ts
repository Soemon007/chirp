import { PENGUIN } from './penguin';

export type Mood = 'away' | 'asleep' | 'idle' | 'thinking' | 'listening' | 'happy' | 'sorry';

const reduced = matchMedia('(prefers-reduced-motion: reduce)');

export class Bird {
  private audio: HTMLAudioElement | null = null;
  private frame = 0;
  private run = 0;
  calm = false;
  volume = 1;

  constructor(private readonly host: HTMLElement) {
    host.innerHTML = PENGUIN;
    host.dataset.mood = 'away';
    this.blinkLater();
    this.peekLater();
  }

  mood(m: Mood) {
    if (this.host.dataset.mood !== m) this.host.dataset.mood = m;
  }

  /** 0 sunny to 3 fed up: how often the user has put it off. */
  temper(level: 0 | 1 | 2 | 3) {
    this.host.dataset.temper = String(level);
  }

  /** Plays the clip with the beak following its loudness. Without a clip, a short silent chatter. */
  async say(clip: { mimeType: string; base64: string } | null, chars: number) {
    this.hush();
    const run = this.run;
    if (!clip) return this.chatter(run, Math.min(2200, 400 + chars * 28));

    const audio = (this.audio = new Audio(`data:${clip.mimeType};base64,${clip.base64}`));
    audio.volume = this.volume;
    audio.onended = () => { if (run === this.run) this.hush(); };
    // Decode a second copy only to read its loudness; playback never depends on it.
    const envelope = await loudness(clip.base64).catch(() => null);
    if (run !== this.run) return;
    try {
      await audio.play();
    } catch {
      if (run === this.run) this.chatter(run, 1500);
      return;
    }
    if (run !== this.run) return audio.pause();
    this.animate(run, () => (envelope
      ? envelope[Math.floor(audio.currentTime * ENVELOPE_HZ)] ?? 0
      : flap(audio.currentTime * 1000)));
  }

  /** Speaks with the computer's own voice. Without a Hindi one, an English voice reads `line`, which is in Roman letters. */
  standIn(text: string, lang: string, line: string) {
    const chars = line.length;
    this.hush();
    const run = this.run;
    const speak = () => {
      const all = speechSynthesis.getVoices();
      const best = (start: string) => {
        const voices = all.filter((v) => v.lang.replace('_', '-').startsWith(start));
        return voices.find((v) => /premium|enhanced/i.test(v.name)) ?? voices[0];
      };
      const own = best(lang);
      const voice = own ?? best('en-IN') ?? best('en');
      if (!voice) return this.chatter(run, Math.min(2200, 400 + chars * 28));
      const u = Object.assign(new SpeechSynthesisUtterance(own ? text : line), { voice, lang: voice.lang, volume: this.volume });
      u.onstart = () => { if (run === this.run) { const start = performance.now(); this.animate(run, () => flap(performance.now() - start)); } };
      u.onend = u.onerror = () => { if (run === this.run) this.hush(); };
      speechSynthesis.speak(u);
    };
    // The list is empty until the system has loaded it.
    if (speechSynthesis.getVoices().length) return speak();
    let asked = false;
    const once = () => { if (!asked && run === this.run) { asked = true; speak(); } };
    speechSynthesis.addEventListener('voiceschanged', once, { once: true });
    setTimeout(once, 700);
  }

  hush() {
    this.run++;
    speechSynthesis.cancel();
    cancelAnimationFrame(this.frame);
    this.audio?.pause();
    this.audio = null;
    this.open(0);
  }

  private chatter(run: number, ms: number) {
    const start = performance.now();
    this.animate(run, () => {
      const t = performance.now() - start;
      if (t < ms) return flap(t);
      queueMicrotask(() => { if (run === this.run) this.hush(); });
      return 0;
    });
  }

  private animate(run: number, level: () => number) {
    if (reduced.matches || this.calm) return;
    let shown = 0;
    const tick = () => {
      if (run !== this.run) return;
      shown += (level() - shown) * 0.45;
      this.open(shown);
      this.frame = requestAnimationFrame(tick);
    };
    tick();
  }

  private open(amount: number) {
    this.host.style.setProperty('--open', amount.toFixed(3));
  }

  /** Asleep, it opens one eye now and then. */
  private peekLater() {
    setTimeout(() => {
      this.host.classList.add('peek');
      setTimeout(() => this.host.classList.remove('peek'), 1500);
      this.peekLater();
    }, 9000 + Math.random() * 9000);
  }

  private blinkLater() {
    setTimeout(() => {
      this.host.classList.add('blink');
      setTimeout(() => this.host.classList.remove('blink'), 130);
      this.blinkLater();
    }, 1800 + Math.random() * 3600);
  }
}

const ENVELOPE_HZ = 60;

const flap = (ms: number) => Math.max(0, Math.sin(ms / 48)) * (0.55 + 0.45 * Math.sin(ms / 170));

async function loudness(base64: string): Promise<number[]> {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const decoded = await new OfflineAudioContext(1, 1, 22050).decodeAudioData(bytes.buffer);
  const data = decoded.getChannelData(0);
  const size = Math.floor(decoded.sampleRate / ENVELOPE_HZ);
  const out: number[] = [];
  let peak = 0;
  for (let i = 0; i < data.length; i += size) {
    let sum = 0;
    const end = Math.min(i + size, data.length);
    for (let j = i; j < end; j++) sum += data[j]! ** 2;
    const rms = Math.sqrt(sum / (end - i));
    peak = Math.max(peak, rms);
    out.push(rms);
  }
  return out.map((v) => (peak ? Math.min(1, (v / peak) * 1.25) : 0));
}
