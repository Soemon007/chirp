import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';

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

/** The operating system's installed speech engine listens locally for two closed phrases. */
export class VideoVoice {
  private child: ChildProcessWithoutNullStreams | null = null;
  private ready = false;

  constructor(private readonly heard: (intent: 'still' | 'clip') => void, private readonly ended: () => void) {}
  get listening() { return this.ready && !!this.child; }

  start(): Promise<void> {
    if (process.platform !== 'win32') return Promise.reject(new Error('Local voice capture is currently available on Windows.'));
    this.stop();
    const child = this.child = windowsSpeech(command);
    child.stdin.end();
    child.stderr.resume();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.child === child) this.stop();
        reject(new Error('Windows speech recognition did not start.'));
      }, 10_000);
      const finish = () => {
        clearTimeout(timer);
        if (this.child === child) {
          this.child = null;
          this.ready = false;
          this.ended();
        }
        reject(new Error('Voice Capture needs microphone access and an installed English Windows speech recognizer.'));
      };
      child.once('error', finish);
      child.once('exit', finish);
      createInterface({ input: child.stdout }).on('line', (line) => {
        if (this.child !== child) return;
        if (line === 'ready') { this.ready = true; clearTimeout(timer); resolve(); }
        else if (this.ready && (line === 'still' || line === 'clip')) this.heard(line);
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

/** Local sample narration. The fixture uses the computer's installed voice. */
export function sampleNarration(text: string, signal: AbortSignal, rate = 0): Promise<Uint8Array> {
  signal.throwIfAborted();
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
