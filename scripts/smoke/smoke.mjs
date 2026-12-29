/**
 * Runs the real app in sample mode, first as a new user, then against a throwaway repo, commits, and follows a nudge through to the
 * draft and the clipboard. Saves what it saw in smoke/. Stops before opening X, so nothing leaves the machine.
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 9333;
const out = 'smoke';
const work = mkdtempSync(join(tmpdir(), 'chirp-smoke-'));
const repo = join(work, 'my-project');
const data = join(work, 'data');
rmSync(out, { recursive: true, force: true });
for (const dir of [out, repo, data]) mkdirSync(dir, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const git = (...args) => execFileSync('git', ['-C', repo, ...args], { stdio: 'pipe' });
const commit = (message) => git('commit', '-q', '--allow-empty', '-m', message);
async function until(what, check, ms = 20_000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) {
    const found = await check();
    if (found) return found;
  }
  throw new Error(`Timed out waiting for ${what}`);
}

git('init', '-q');
git('config', 'user.name', 'Smoke Test');
git('config', 'user.email', 'smoke@example.com');
commit('Start');
writeFileSync(join(data, 'settings.json'), JSON.stringify({ folder: repo, replay: true }));

/** CHIRP_EXE: an installed Chirp, instead of the one in this folder. */
const installed = process.env.CHIRP_EXE;
const root = process.platform === 'linux' && process.getuid() === 0;
const electron = installed ? null : createRequire(import.meta.url)('electron');
const start = (profile) => spawn(installed || electron, [...(installed ? [] : ['.']), '--mock', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, ...(root ? ['--no-sandbox'] : [])],
  { stdio: 'inherit', env: { ...process.env, NODE_OPTIONS: '', CHIRP_CLIPS: join(work, 'clips') } });
let app;

/** The whole desktop as Windows shows it, taskbar included. */
function desktop(name, check = true) {
  if (process.platform !== 'win32') return;
  const file = join(process.cwd(), out, `${name}.png`);
  execFileSync('powershell', ['-NoProfile', '-Command', `
    Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $i = New-Object System.Drawing.Bitmap $b.Width, $b.Height
    [System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
    $i.Save('${file.replaceAll("'", "''")}')
    # Find the penguin by the orange folder it sits in, to check that it really stands on the taskbar.
    $w = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
    $left = 99999; $right = -1; $low = -1
    for ($x = [Math]::Max(0, $b.Width - 460); $x -lt $b.Width; $x += 2) { for ($y = [Math]::Max(0, $b.Height - 420); $y -lt $b.Height; $y += 2) {
      $c = $i.GetPixel($x, $y)
      if ([Math]::Abs($c.R - 207) -lt 6 -and [Math]::Abs($c.G - 74) -lt 6 -and [Math]::Abs($c.B - 32) -lt 8) {
        $left = [Math]::Min($left, $x); $right = [Math]::Max($right, $x); $low = [Math]::Max($low, $y) } } }
    Write-Output "Screen $($b.Width)x$($b.Height), taskbar starts at y=$($w.Bottom), penguin from x=$left to x=$right, lowest at y=$low"
    if ('${check}' -eq 'false') { exit 0 }
    if ($right -lt 0) { Write-Error 'The penguin is not on the screen'; exit 1 }
    if ($low -ge $w.Bottom -or $low -lt $w.Bottom - 12) { Write-Error 'The penguin is not standing on the taskbar'; exit 1 }`], { stdio: 'inherit' });
}

async function attach(file) {
  const page = await until(file, () => fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json())
    .then((all) => all.find((t) => t.url.endsWith(file))).catch(() => null));
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  const replies = new Map();
  let id = 0;
  socket.onmessage = (e) => { const m = JSON.parse(e.data); replies.get(m.id)?.(m); replies.delete(m.id); };
  const call = (method, params = {}) => new Promise((resolve) => { replies.set(++id, resolve); socket.send(JSON.stringify({ id, method, params })); });
  const run = async (expression) => {
    const { result } = await call('Runtime.evaluate', { expression, returnByValue: true });
    if (result?.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? 'Page script failed');
    return result?.result?.value;
  };
  const picture = async (name, check = true) => {
    await sleep(900); // let the penguin settle
    const { result } = await call('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(out, `${name}-window.png`), Buffer.from(result.data, 'base64'));
    desktop(name, check);
  };
  const click = (label) => run(`(() => { const b = [...document.querySelectorAll('button')].find((b) => b.textContent === ${JSON.stringify(label)}); if (!b) throw new Error('No button: ' + ${JSON.stringify(label)}); b.click(); })()`);
  const view = (name) => until(`the ${name} view`, () => run(`document.getElementById('bubble')?.dataset.view === '${name}' && !document.getElementById('bubble').classList.contains('leaving')`));
  return { run, picture, click, view };
}

/** The demo project, as someone sees it who has no key, no folder and little time. */
async function judge({ run, picture, click, view }) {
  const text = (selector) => run(`document.querySelector('${selector}')?.textContent ?? ''`);
  const open = async (n) => { await view('demo'); await run(`document.querySelectorAll('.stage')[${n}].click()`); await view('demo-stage'); };
  await click('Try the demo project');
  await view('demo');
  await picture('demo-1-days', false);

  await open(0);
  await picture('demo-2-day', false);
  await click('Wake Chirp');
  await view('nudge');
  await picture('demo-3-nudge', false);
  await click('X');
  await view('draft');
  await picture('demo-4-draft', false);
  await click('All stages');

  await open(1);
  await click('Wake Chirp');
  await view('ask');
  await picture('demo-5-question', false);
  await click('Use a sample answer');
  await until('the sample answer', () => run(`document.getElementById('answer')?.value.includes('timezone')`));
  await picture('demo-6-answer', false);
  await click('Save');
  await view('saved');
  await click('Write a post');
  await view('draft');
  if (!(await run(`document.getElementById('post').value`)).startsWith('[sample] Tide alert ek ghanta late')) throw new Error('The demo post is not about the bug');
  await picture('demo-7-post', false);
  await run(`document.querySelector('.close').click()`);

  // Their own words end up in the post.
  await open(2);
  await click('Wake Chirp');
  await view('ask');
  await click('Type');
  await run(`(() => { const a = document.getElementById('answer'); a.value = 'I wrote this one myself.'; a.oninput(); })()`);
  await click('Save');
  await view('saved');
  await click('Write a post');
  await view('draft');
  if (!(await run(`document.getElementById('post').value`)).includes('I wrote this one myself.')) throw new Error('The visitor\'s own words are not in the demo post');
  await click('All stages');

  await open(3);
  await click('Wake Chirp');
  await view('nudge');
  const line = await run(`document.querySelector('.line').getAttribute('aria-label')`);
  if (!line.startsWith('14 commits, zero posts')) throw new Error(`The last demo stage said: ${line}`);
  await picture('demo-8-fed-up', false);
  await click('LinkedIn');
  await view('draft');
  await picture('demo-9-launch', false);
  await click('All stages');
  await view('demo');
  await click('English');
  await until('the end of the demo', async () => (await text('.title')).startsWith("That's Chirp"));
  await picture('demo-10-done', false);
  await click('Use my own project');
  console.log('Demo: four stages, sample and own answers.');
}

async function firstRun() {
  app = start(join(work, 'new-user'));
  const { run, picture, click, view } = await attach('index.html');
  await view('welcome');
  await picture('0-welcome', false);
  await judge({ run, picture, click, view });
  // Without a folder it ends at the setup. The tour is still a click away in the menu.
  await view('setup');
  await run(`chirp.send({ type: 'tour-start' })`);
  await view('tour');
  const stops = await run(`document.querySelectorAll('.stops i').length`);
  for (let i = 1; i < stops; i++) await click('Next');
  await click('Give me a folder');
  await view('setup');
  await picture('0-folder', false);
  await run(`chirp.send({ type: 'open-settings' })`);
  const settings = await attach('settings.html');
  await until('the settings', () => settings.run(`document.querySelectorAll('.switch').length > 5 && document.querySelector('output')?.textContent === '100%'`));
  await settings.run(`(() => { const s = document.querySelectorAll('input[type=range]')[1]; s.value = 60; s.oninput(); })()`);
  await until('the sleeping size', () => run(`document.documentElement.style.getPropertyValue('--nap') === '0.6'`));
  await sleep(600);
  desktop('0-settings', false);
  console.log(`Tour: ${stops} stops. Settings work.`);
  const gone = new Promise((r) => app.once('exit', r));
  app.kill();
  await gone;
  await sleep(1000);
}

try {
  await firstRun();
  app = start(data);
  const { run, picture, click, view } = await attach('index.html');

  await sleep(2500); // the watcher reads HEAD before it starts looking for changes
  let last = '';
  for (const [i, message] of ['Show tide times for the nearest harbour', 'Add a dark mode', 'Remember the last harbour', 'Warn when the tide turns'].entries()) {
    commit(message);
    last = await until(`nudge ${i + 1}`, async () => {
      const line = await run(`document.getElementById('bubble').classList.contains('leaving') ? '' : document.querySelector('.line')?.getAttribute('aria-label') ?? ''`);
      return line && line !== last && line;
    });
    console.log(`Nudge ${i + 1}: ${last}`);
    if (i === 0) await picture('1-first-nudge');
    if (i === 3) await picture('2-fourth-nudge');
    if (i < 3) { await click('Not now'); await sleep(700); }
  }
  if (!last.startsWith('4 commits, zero posts')) throw new Error(`The fourth nudge should count the commits, but was: ${last}`);

  await click('X');
  await view('draft');
  await picture('3-draft');
  const text = await run(`document.getElementById('post').value`);
  if (!text.startsWith('[sample]')) throw new Error(`Unexpected draft: ${text}`);
  const shot = await run(`!!document.querySelector('.thumb img')`);
  console.log(`Screenshot next to the draft: ${shot ? 'yes' : 'no'}`);
  await click('English');
  if ((await run(`document.getElementById('post').value`)) === text) throw new Error('Switching to English did not change the draft');
  // The panel is drawn behind the page, so it has to follow every change of height.
  for (const tab of ['LinkedIn', 'Hinglish', 'English', 'X']) {
    await click(tab);
    await sleep(300);
    await run(`chirp.send({ type: 'picture-cancel' })`);
    await sleep(300);
    const [page, panel] = await run(`[document.getElementById('bubble').offsetHeight, document.querySelector('.shape path').getBBox().height]`);
    if (panel < page) throw new Error(`After a click on ${tab} the bubble is ${page} px high, but its panel only ${panel}`);
  }

  // Undo something that was built, and the penguin asks about that instead.
  await click('Hinglish');
  await run(`document.querySelector('.close').click()`);
  await sleep(700);
  const file = join(repo, 'poll.txt');
  const lines = (word) => Array.from({ length: 12 }, (_, i) => `${word} ${i}`).join('\n');
  for (const [word, message] of [['alarm', 'Use alarms'], ['poll', 'Poll every minute']]) { writeFileSync(file, lines(word)); git('add', '-A'); commit(message); await sleep(4000); }
  await run(`chirp.send({ type: 'close' })`);
  await sleep(700);
  writeFileSync(file, lines('alarm'));
  git('add', '-A');
  commit('Back to alarms');
  await view('ask');
  const question = await run(`document.querySelector('.line').textContent`);
  console.log(`Question: ${question}`);
  if (!question.startsWith('"Poll every minute" hata diya')) throw new Error('That is not about the undone work');
  await picture('4-question');
  const plays = (what) => until(what, () => run(`(() => { const v = document.querySelector('.clip video'); return v?.readyState >= 2 && v.duration > 1 && v.duration; })()`));
  console.log(`Clip next to the question: ${(await plays('the clip')).toFixed(1)} s`);
  await click('Type');
  await run(`(() => { const a = document.getElementById('answer'); a.value = 'Polling ne battery kha li.'; a.oninput(); })()`);
  await click('Save');
  await view('saved');
  await click('Write a post');
  await view('draft');
  await picture('5-from-the-diary');
  if (!(await run(`document.getElementById('post').value`)).includes('Polling ne battery kha li.')) throw new Error('The answer is not in the draft');
  await plays('the clip next to the draft');
  await run(`chirp.send({ type: 'open-diary' })`);
  await view('diary');
  await click('Make a short');
  await until('the short', () => run(`document.getElementById('bubble').dataset.view === 'short'`), 180_000);
  console.log(`Short: ${(await plays('the short')).toFixed(1)} s`);
  await picture('6-short');
  if (git('status', '--porcelain').toString()) throw new Error('Chirp left something in the project');
  console.log('Smoke test passed');
} finally {
  app?.kill();
}
process.exit();
