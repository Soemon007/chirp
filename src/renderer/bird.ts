/**
 * The character: a midnight-blue penguin in three-quarter view, looking into the screen.
 * Groups nest so each motion owns one transform: .pop (rise) > .lean (tilt, hop) > .breath > .face > .eye / beak.
 * The body runs past the bottom of the viewBox so it always looks cut off by the Dock or taskbar.
 */
const BIRD_SVG = `
<svg viewBox="0 0 160 150" width="160" height="150">
  <g class="pop"><g class="lean"><g class="breath">
    <g class="far-wing">
      <path d="M18.4 159 H38 Q38 184 28.2 184 Q18.4 184 18.4 159Z" fill="var(--pd)"/>
      <path class="rim" d="M40.8 93.8 Q24 106.4 17 124.6 Q12.8 138.6 18.4 159.6 L38 159.6Z" fill="var(--pd)"/>
      <path d="M40.8 93.8 Q25.4 106.4 18.4 124.6 L24 127.4 Q32.4 112 40.8 100.8Z" fill="var(--pl)"/>
    </g>
    <g class="body">
      <path d="M24 159 H133.2 V215 H24Z" fill="var(--pb)"/><path d="M56.2 159 H102.4 V215 H56.2Z" fill="var(--ps)"/><path d="M32.4 159 H56.2 V215 H32.4Z" fill="var(--ph)"/>
      <path class="rim" d="M133.2 159.6 Q127.6 124.6 116.4 99.4 Q110.8 85.4 98.2 82.6 L52 82.6 Q40.8 85.4 35.2 99.4 Q26.8 124.6 24 159.6Z" fill="var(--pb)"/>
      <path d="M52 82.6 Q40.8 85.4 35.2 99.4 Q26.8 124.6 24 159.6 L35.2 159.6 Q39.4 124.6 45 98Z" fill="var(--pd)"/>
      <path d="M98.2 82.6 Q110.8 85.4 116.4 99.4 Q127.6 124.6 133.2 159.6 L102.4 159.6 Q99.6 121.8 92.6 96.6Z" fill="var(--pl)"/>
      <path d="M102.4 159.6 Q98.2 119 87 95.2 Q78.6 81.2 64.6 81.2 Q52 81.2 45 93.8 Q36.6 112 32.4 159.6Z" fill="var(--ps)"/>
      <path d="M61.8 81.5 Q52 82.2 45 93.8 Q36.6 112 32.4 159.6 L56.2 159.6 Q58.3 117.6 61.8 81.5Z" fill="var(--ph)"/>
      <path d="M89.8 100.8 Q78.6 82.6 64.6 81.2 Q53.4 81.9 46.4 92.4 Q59 99.4 74.4 101.5 Q84.2 102.2 89.8 100.8Z" fill="var(--pk)" fill-opacity="0.6"/>
      <path d="M61.8 81.9 Q58.3 119 56.2 159.6" fill="none" stroke="var(--pk)" stroke-width="1" stroke-linecap="round"/>
      <ellipse cx="76" cy="83" rx="27" ry="9" fill="var(--pb)"/>
      <path d="M131.3 116.9 L134.2 127Z" fill="none" stroke="var(--pp)" stroke-width="3" stroke-linecap="round"/><path d="M125.8 116.9 L128.7 127Z" fill="none" stroke="var(--pp)" stroke-width="3" stroke-linecap="round"/>
      <g class="x scarf"><path d="M88 96 L106 92 Q113 108 113 126 L95 129 Q95 112 88 96Z" fill="var(--s2)"/><path d="M93 113 L111.500 110 M94.500 121 L112.500 118" stroke="var(--s3)" stroke-width="3"/><path d="M45 79 Q76 92 107 78 Q113 86 109 94 Q78 111 43 96 Q40 86 45 79Z" fill="var(--s1)"/><path d="M58 85.500 L55 100 M74 88 L73 103.500 M91 86 L93 101" stroke="var(--s3)" stroke-width="3"/></g>
    </g>
    <g class="wing">
      <path d="M116.4 159 H144.4 Q144.4 184 130.4 184 Q116.4 184 116.4 159Z" fill="var(--pd)"/>
      <path class="rim" d="M112.2 92.4 Q131.8 106.4 141.6 127.4 Q147.2 141.4 144.4 159.6 L116.4 159.6 Q110.8 131.6 108 112Z" fill="var(--pl)"/>
      <path d="M112.2 92.4 Q122 112 127.6 131.6 Q130.4 145.6 130.4 159.6 L116.4 159.6 Q110.8 131.6 108 112Z" fill="var(--pd)"/>
      <path d="M114.3 95.2 Q131.8 109.2 140.9 128.8 Q144.4 138.6 144.4 151.2" fill="none" stroke="var(--pe)" stroke-width="1" stroke-linecap="round"/>
    </g>
    <g class="face">
      <path class="rim" d="M102.4 82.6 Q112.2 77 116.4 64.4 Q120.6 47.6 115 32.2 Q108 15.4 88.4 7 Q73 1.4 57.6 8.4 Q40.8 16.8 35.2 33.6 Q31 50.4 39.4 68.6 Q45 79.8 54.8 82.6Z" fill="var(--pb)"/>
      <path d="M102.4 82.6 Q112.2 77 116.4 64.4 Q120.6 47.6 115 32.2 Q109.4 18.2 98.2 11.9 Q94 36.4 98.2 63Z" fill="var(--pd)"/>
      <path d="M98.2 12.6 Q85.6 5.6 71.6 3.5 Q59 4.9 46.4 15.4 Q60.4 21 74.4 19.6 Q87 18.2 98.2 12.6Z" fill="var(--pc)"/>
      <path d="M96.8 12.6 Q84.2 6.3 71.6 4.2 Q60.4 5.6 47.8 14.7" fill="none" stroke="var(--pr)" stroke-width="0.9" stroke-linecap="round"/>
      <path d="M95.4 33.6 Q85.6 25.9 73 28 Q63.2 32.2 61.8 46.2 L64.6 77 Q78.6 79.8 91.2 72.8 Q99.6 63 98.2 46.2 Q98.2 37.8 95.4 33.6Z" fill="var(--ps)"/>
      <path d="M57.6 40.6 Q47.8 28 40.1 32.2 Q33.8 40.6 36.6 54.6 Q39.4 70 49.2 75.6 Q57.6 77 59 67.2Z" fill="var(--ph)"/>
      <path d="M74.4 18.2 Q60.4 18.2 47.8 25.2 Q56.2 36.4 61.1 46.9 Q67.4 35 74.4 18.2Z" fill="var(--pb)"/>
      <path d="M70.9 19.6 Q64.6 30.8 61.1 44.8" fill="none" stroke="var(--pc)" stroke-width="0.8" stroke-linecap="round"/>
      <g class="eye near">
        <path d="M89.8 46.5 C89.8 42.1 85.2 40 79.3 40.7 C73.3 41.4 69.6 44 70.1 47.7 C70.5 51.7 74.4 54 80.6 53.5 C86.6 52.9 89.8 50.5 89.8 46.5Z" fill="var(--pd)" stroke="var(--pk)" stroke-width="0.6"/>
        <g class="pupil"><ellipse cx="79.3" cy="46.9" rx="4.6" ry="4.8" fill="#0f1322"/><circle cx="77.6" cy="44.9" r="2" fill="#fff"/><circle cx="80.8" cy="48.7" r="0.9" fill="var(--spark)"/></g>
      </g>
      <g class="eye far">
        <path d="M53.8 47.2 C53.8 43.7 50.5 41.4 45.8 41.4 C41.4 41.4 38 43.5 38.1 47 C38.3 50.5 41.4 52.8 46.1 52.8 C50.7 52.8 53.8 50.7 53.8 47.2Z" fill="var(--pd)" stroke="var(--pk)" stroke-width="0.6"/>
        <g class="pupil"><ellipse cx="45.8" cy="47" rx="3.9" ry="4.3" fill="#0f1322"/><circle cx="44.6" cy="45.1" r="1.8" fill="#fff"/><circle cx="47.2" cy="48.6" r="0.8" fill="var(--spark)"/></g>
      </g>
      <g class="lids" fill="none" stroke="var(--pd)" stroke-width="2.8" stroke-linecap="round"><path class="lid-near" d="M71.500 46 Q80.500 53.500 89.500 46"/><path d="M39.500 46 Q46 53 52.500 46"/></g>
      <g class="smiles" fill="none" stroke="var(--pd)" stroke-width="2.800" stroke-linecap="round"><path d="M88 49 Q79.7 40.6 71.2 49"/><path d="M52.7 49 Q45.7 41.3 39.1 48.6"/></g>
      <g class="brows" fill="none" stroke="var(--pd)" stroke-width="4.400" stroke-linecap="round"><path class="brow-far" d="M37 35 L53 41.500"/><path class="brow-near" d="M69.500 41.500 L92 33.500"/></g>
      <g class="x blush" fill="var(--blush)"><ellipse cx="85.500" cy="64" rx="7" ry="4.200"/><ellipse cx="43" cy="62" rx="4" ry="3.500"/></g>
      <g class="x mask"><path d="M92 42 Q106 39 118 41 L118.500 48 Q106 47 92 51Z" fill="var(--pd)"/><path d="M36 44 Q36 36 46 36 H86 Q97 36 97 47 Q96 60 82 60 Q70 60 66 51 Q62 49 59 51 Q56 58 47 58 Q36 57 36 44Z" fill="var(--pd)" stroke="var(--hp)" stroke-width="1.800"/><path d="M73 46 Q81 53 89 46 M41 46 Q47 52 53 46" fill="none" stroke="var(--hp)" stroke-width="2.600" stroke-linecap="round"/></g>
      <path class="mouth" d="M66 54 L27 58 Q35 71 66 63Z" fill="#8f2413"/>
      <g class="beak-low">
        <path d="M66.7 54.6 L54.8 58.1 Q40.8 58.8 24.7 58.4 Q26.8 60.2 33.8 61.2 Q47.8 63 56.2 62.3 L66.7 58.8Z" fill="var(--b2)"/>
        <path d="M66.7 58.8 L56.2 62.3 Q45 63 33.8 61.2 Q40.8 65.1 53.4 65.8 Q61.8 65.5 66.7 62.3Z" fill="var(--b3)"/>
      </g>
      <path d="M66.7 48.3 Q50.6 47.6 25.4 56 Q22.6 57 24.7 58.4 Q40.8 58.8 54.8 58.1 L66.7 54.6Z" fill="var(--b1)"/>
      <path d="M65.3 56.3 Q49.2 59.1 26.8 58.5" fill="none" stroke="var(--b4)" stroke-width="0.9" stroke-linecap="round"/>
      <path d="M64.6 49.3 Q49.2 49.3 28.2 56" fill="none" stroke="var(--b5)" stroke-width="1" stroke-linecap="round"/>
      <g class="x phones"><path d="M109 40 Q110 0 72 0 Q45 1 38 22" fill="none" stroke="var(--pd)" stroke-width="6.500" stroke-linecap="round"/><path d="M109 40 Q110 0 72 0 Q45 1 38 22" fill="none" stroke="var(--hp)" stroke-width="2.2" stroke-linecap="round"/><rect x="99" y="33" width="19" height="29" rx="9.500" fill="var(--pd)"/><rect x="102.500" y="37" width="12" height="21" rx="6" fill="var(--hp)"/></g>
      <g class="x cap"><path d="M42 24 Q52 -14 88 -14 Q126 -12 133 26 Q135 33 129 34 Q123 34 121 27 Q117 14 108 14 Q110 20 110 25Z" fill="var(--s1)"/><path d="M66 -9 Q56 4 56 20 M88 -13 Q84 2 86 20 M108 -7 Q104 4 108 14" fill="none" stroke="var(--s3)" stroke-width="3.500"/><circle cx="128" cy="37" r="7.500" fill="#fff"/><path d="M40 27 Q74 10 112 26" fill="none" stroke="#fff" stroke-width="11" stroke-linecap="round"/></g>
    </g>
  </g></g></g>
</svg>`;

export type Mood = 'away' | 'asleep' | 'idle' | 'thinking' | 'listening' | 'happy' | 'sorry';

const reduced = matchMedia('(prefers-reduced-motion: reduce)');

export class Bird {
  private audio: HTMLAudioElement | null = null;
  private frame = 0;
  private run = 0;

  constructor(private readonly host: HTMLElement) {
    host.innerHTML = BIRD_SVG;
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
