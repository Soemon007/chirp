import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { shell, systemPreferences } from 'electron';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { spokenCommand, type Spoken } from '../video/hey';

const command = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$available = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()
$recognizer = @($available | Where-Object { $_.Culture.Name -like 'en-*' })[0]
if (!$recognizer) { throw 'An installed English speech recognizer is required.' }
$engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine($recognizer)
$choices = New-Object System.Speech.Recognition.Choices
$choices.Add([string[]] @('hey chirp take a screenshot', 'hey chirp record a clip'))
$builder = New-Object System.Speech.Recognition.GrammarBuilder
$builder.Culture = $recognizer.Culture
$builder.Append($choices)
$engine.LoadGrammar((New-Object System.Speech.Recognition.Grammar($builder)))
$engine.SetInputToDefaultAudioDevice()
[Console]::WriteLine('ready')
while ($true) {
  $result = $engine.Recognize([TimeSpan]::FromSeconds(2))
  if ($result -and $result.Confidence -ge 0.80) {
    if ($result.Text -eq 'hey chirp take a screenshot') { [Console]::WriteLine('still') }
    if ($result.Text -eq 'hey chirp record a clip') { [Console]::WriteLine('clip') }
  }
}
`;

function windowsSpeech(script: string) {
  return spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
    { windowsHide: true, stdio: 'pipe' });
}

/** The test speaks through a recording, because a cloud Mac has no microphone. */
const heyArguments = () => (process.env.CHIRP_HEY_RECORDING ? ['--file', process.env.CHIRP_HEY_RECORDING] : []);

/** Comes with the installed Mac app. macOS doesn't let Chirp use speech recognition when it runs from the code. */
const macHelper = join(process.resourcesPath ?? '', 'hey-chirp');

const WHY: Record<string, string> = {
  'no-speech-permission': 'Allow Chirp under System Settings, Privacy & Security, Speech Recognition, then turn Voice Capture on again.',
  'no-microphone': 'Voice Capture found no microphone it may use. Check System Settings, Privacy & Security, Microphone.',
  'no-dictation': '“Hey Chirp” uses this Mac’s own speech recognition, which is off. Turn on Dictation in System Settings, Keyboard, then try again.',
  'no-model': 'This Mac has no English speech recognition of its own yet. Turn on Dictation in System Settings, Keyboard, add English, wait for its download, and try again.',
};
const WINDOWS_WHY = 'Voice Capture needs microphone access and an installed English Windows speech recognizer.';

/** The operating system's installed speech engine listens locally for two closed phrases. */
export class VideoVoice {
  private child: ChildProcessWithoutNullStreams | null = null;
  private ready = false;

  static readonly available = process.platform === 'win32' || (process.platform === 'darwin' && existsSync(macHelper));

  /** `words` hears what was understood, or null when the microphone gives only silence. Nothing keeps it. */
  constructor(private readonly heard: (intent: Spoken) => void, private readonly ended: (why: string) => void,
    private readonly words: (words: string | null) => void = () => {}) {}
  get listening() { return this.ready && !!this.child; }

  async start(): Promise<void> {
    if (!VideoVoice.available) throw new Error('“Hey Chirp” comes with the installed app on Windows and Mac. Use the capture buttons.');
    const mac = process.platform === 'darwin';
    if (mac && !heyArguments().length && !(await systemPreferences.askForMediaAccess('microphone'))) throw new Error(WHY['no-microphone']);
    this.stop();
    const child = this.child = mac ? spawn(macHelper, heyArguments(), { stdio: 'pipe' }) : windowsSpeech(command);
    // The Mac helper leaves when this closes, so it never outlives Chirp.
    child.stdin.on('error', () => {});
    if (!mac) child.stdin.end();
    child.stderr.resume();
    return new Promise((resolve, reject) => {
      let why = mac ? 'Speech recognition did not start on this Mac.' : WINDOWS_WHY;
      // On a Mac, the person may first have to answer a question from macOS.
      const timer = setTimeout(() => {
        if (this.child === child) this.stop();
        reject(new Error(mac ? why : 'Windows speech recognition did not start.'));
      }, mac ? 60_000 : 10_000);
      const finish = () => {
        clearTimeout(timer);
        if (this.child === child) {
          const started = this.ready;
          this.child = null;
          this.ready = false;
          if (started) this.ended(why);
        }
        reject(new Error(why));
      };
      child.once('error', finish);
      child.once('close', finish);
      let acted = '';
      createInterface({ input: child.stdout }).on('line', (line) => {
        if (this.child !== child) return;
        if (WHY[line]) why = WHY[line];
        else if (line.startsWith('failed')) why = 'macOS speech recognition failed:' + line.slice(6);
        else if (line === 'ready') { this.ready = true; clearTimeout(timer); resolve(); }
        else if (!this.ready) return;
        else if (!mac) { if (line === 'still' || line === 'clip') this.heard(line); }
        else if (line === 'silent') this.words(null);
        else {
          const [turn = '', words = ''] = line.split('\t');
          if (turn === acted || !words) return;
          const spoken = spokenCommand(words);
          if (!spoken) return this.words(words.length > 70 ? '…' + words.slice(-70) : words);
          acted = turn; // The rest of this turn still holds the same words.
          child.stdin.write('next\n');
          this.heard(spoken);
        }
      });
    });
  }

  stop() {
    const child = this.child;
    this.child = null;
    this.ready = false;
    child?.kill();
  }
}

const SOUNDS = { heard: 'Pop', saved: 'Glass', stopped: 'Basso' };

/** Tells somebody who looks at another window what became of a spoken command. */
export function captureSound(what: keyof typeof SOUNDS) {
  if (process.platform !== 'darwin') { shell.beep(); return; }
  spawn('/usr/bin/afplay', [`/System/Library/Sounds/${SOUNDS[what]}.aiff`], { stdio: 'ignore' }).on('error', () => {});
}

/** macOS speaks into a file. Around 175 words a minute is its normal speed. */
async function macNarration(text: string, signal: AbortSignal, rate: number): Promise<Uint8Array> {
  const folder = await mkdtemp(join(tmpdir(), 'chirp-voice-'));
  const file = join(folder, 'line.wav');
  try {
    await new Promise<void>((resolve, reject) => {
      const child = spawn('/usr/bin/say', ['-o', file, '--file-format=WAVE', '--data-format=LEI16@24000', '-r', String(Math.round(175 * (1 + rate / 25))), '-f', '-'],
        { stdio: ['pipe', 'ignore', 'ignore'], signal, timeout: 20_000 });
      child.once('error', reject);
      child.once('close', (code) => code === 0 ? resolve() : reject(new Error()));
      child.stdin.on('error', () => {});
      child.stdin.end(text);
    });
    return new Uint8Array(await readFile(file));
  } catch {
    signal.throwIfAborted();
    throw new Error('The local sample voice is unavailable. Choose captions or import narration.');
  } finally { await rm(folder, { recursive: true, force: true }).catch(() => {}); }
}

/** Local sample narration. The fixture uses the computer's installed voice. */
export function sampleNarration(text: string, signal: AbortSignal, rate = 0): Promise<Uint8Array> {
  signal.throwIfAborted();
  if (process.platform === 'darwin') return macNarration(text, signal, rate);
  if (process.platform !== 'win32') return Promise.reject(new Error('Choose captions or import a narration recording.'));
  const child = windowsSpeech(`
    $ErrorActionPreference = 'Stop'
    Add-Type -AssemblyName System.Speech
    $text = [Console]::In.ReadToEnd()
    $voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
    $voice.Rate = ${Math.max(-10, Math.min(10, Math.round(rate)))}
    $stream = New-Object IO.MemoryStream
    $voice.SetOutputToWaveStream($stream)
    $voice.Speak($text)
    $voice.SetOutputToNull()
    $voice.Dispose()
    [Console]::WriteLine([Convert]::ToBase64String($stream.ToArray()))
  `);
  child.stderr.resume();
  child.stdin.on('error', () => {});
  child.stdin.end(text);
  return new Promise((resolve, reject) => {
    let output = '';
    const abort = () => child.kill();
    const timer = setTimeout(abort, 20_000);
    signal.addEventListener('abort', abort, { once: true });
    child.stdout.setEncoding('utf8').on('data', (data: string) => {
      output += data;
      if (output.length > 4_000_000) child.kill();
    });
    child.once('error', reject);
    child.once('close', (code) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      if (code === 0 && output.trim()) resolve(new Uint8Array(Buffer.from(output.trim(), 'base64')));
      else reject(new Error('The local sample voice is unavailable. Choose captions or import narration.'));
    });
  });
}
