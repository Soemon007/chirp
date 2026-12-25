/**
 * The character: a round marigold bulbul with a leaf-green crest.
 * Groups nest so each motion owns one transform: .pop (rise) > .lean (tilt, hop) > .breath > .face > .eye / beak.
 * The body runs past the bottom of the viewBox so it always looks cut off by the taskbar.
 */
const BIRD_SVG = `
<svg viewBox="0 0 160 150" width="160" height="150">
  <g class="pop"><g class="lean"><g class="breath">
    <g class="tail">
      <path d="M112 118 L150 84 Q158 82 156 91 L128 138 Z" fill="#1f7d66"/>
      <path d="M114 128 L156 106 Q163 107 158 115 L126 146 Z" fill="#2f9a80"/>
    </g>
    <path d="M26 96 C26 58 50 40 82 40 C116 40 134 66 134 104 C134 150 118 176 80 176 C42 176 26 142 26 96 Z" fill="#f4a51c"/>
    <path d="M30 122 C36 100 56 96 72 98 C94 101 104 122 100 176 L54 176 C38 166 28 146 30 122 Z" fill="#fff6e0"/>
    <path d="M50 124 q6 6 12 0 M66 134 q6 6 12 0 M46 142 q6 6 12 0 M78 122 q5 5 10 0" fill="none" stroke="#f0c777" stroke-width="2.6" stroke-linecap="round"/>
    <g class="wing">
      <path d="M104 92 C126 90 138 112 131 142 C128 152 122 157 116 158 C104 146 96 122 104 92 Z" fill="#d9820b"/>
      <path d="M112 128 q7 5 15 2 M111 114 q9 6 20 2" fill="none" stroke="#a95f03" stroke-width="2.6" stroke-linecap="round"/>
    </g>
    <g class="face">
      <g class="crest" fill="#1f7d66">
        <path d="M92 42 C96 24 108 14 122 12 C126 12 126 16 123 18 C114 26 112 36 110 50 Z"/>
        <path fill="#17604f" d="M78 40 C78 20 88 6 100 1 C105 0 106 4 103 7 C96 18 98 30 100 46 Z"/>
        <path d="M64 42 C60 26 64 12 73 5 C77 3 79 6 78 10 C75 22 82 32 88 44 Z"/>
      </g>
      <path d="M26 82 C24 50 48 32 78 32 C108 32 126 52 124 80 C122 104 100 114 74 114 C46 114 28 104 26 82 Z" fill="#f4a51c"/>
      <path d="M44 48 C54 34 68 31 80 32 C102 32 118 43 122 62 C108 48 92 46 80 50 C66 54 54 54 44 48 Z" fill="#1f7d66"/>
      <ellipse cx="97" cy="91" rx="10.5" ry="7" fill="#e2502d"/>
      <ellipse cx="33.500" cy="90" rx="5.500" ry="5.500" fill="#e2502d"/>
      <g class="eye">
        <circle cx="82" cy="72" r="13.500" fill="#fff"/>
        <g class="pupil"><circle cx="79.500" cy="72.500" r="9" fill="#1d1a16"/><circle cx="76.500" cy="68.800" r="3.200" fill="#fff"/><circle cx="82.500" cy="76.500" r="1.500" fill="#fff"/></g>
      </g>
      <g class="eye">
        <ellipse cx="43" cy="72" rx="10.500" ry="13" fill="#fff"/>
        <g class="pupil"><ellipse cx="40.800" cy="72.500" rx="7.400" ry="8.800" fill="#1d1a16"/><circle cx="38.500" cy="68.800" r="2.900" fill="#fff"/><circle cx="43.500" cy="76.500" r="1.300" fill="#fff"/></g>
      </g>
      <g class="lids" fill="none" stroke="#173f36" stroke-width="3.800" stroke-linecap="round"><path class="lid-near" d="M70 73 Q82 83 94 73"/><path d="M34 73 Q43 82 52 73"/></g>
      <g class="brows" fill="none" stroke="#173f36" stroke-width="6" stroke-linecap="round">
        <path class="brow-far" d="M33 55 L51 60"/>
        <path class="brow-near" d="M70 60 L96 53"/>
      </g>
      <g class="beak-low"><path d="M44 89 C50 93 62 93 69 88 C67 99 57 104 50 101 C46 99 44 94 44 89 Z" fill="#8f2c12"/><path d="M46 94 C52 98 60 97 66.500 93 C64 100 56 104 50 101 C48 100 46.500 97 46 94 Z" fill="#2c4a42"/></g>
      <path class="beak-up" d="M42 90 C44 82 50 77 57 77 C64 77 70 82 71 88 C64 92 56 93 50 94 C46 95 43 95 42 90 Z" fill="#173f36"/>
      <path d="M52 83 q4 -2.500 8 -1" fill="none" stroke="#5d8378" stroke-width="2.200" stroke-linecap="round"/>
    </g>
  </g></g></g>
</svg>`;

export type Mood = 'away' | 'asleep' | 'idle' | 'thinking' | 'listening' | 'happy' | 'sorry';

const reduced = matchMedia('(prefers-reduced-motion: reduce)');

export class Bird {
  private readonly beak: SVGGElement;
  private audio: HTMLAudioElement | null = null;
  private frame = 0;
  private run = 0;

  constructor(private readonly host: HTMLElement) {
    host.innerHTML = BIRD_SVG;
    host.dataset.mood = 'away';
    this.beak = host.querySelector<SVGGElement>('.beak-low')!;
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

  /** Speaks with the computer's own voice. Stays silent if it has none for the language. */
  standIn(text: string, lang: string, chars: number) {
    this.hush();
    const run = this.run;
    const speak = () => {
      const voices = speechSynthesis.getVoices().filter((v) => v.lang.replace('_', '-') === lang);
      const voice = voices.find((v) => /premium|enhanced/i.test(v.name)) ?? voices[0];
      if (!voice) return this.chatter(run, Math.min(2200, 400 + chars * 28));
      const u = Object.assign(new SpeechSynthesisUtterance(text), { voice, lang });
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
    if (reduced.matches) return;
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
    this.beak.style.transform = `translateY(${(amount * 7).toFixed(2)}px) rotate(${(-amount * 9).toFixed(2)}deg)`;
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
