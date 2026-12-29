/** Runs the offline video flow through Electron with an isolated demo profile. */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const installed = process.env.CHIRP_EXE;
const electron = installed || createRequire(import.meta.url)('electron');
const exportSample = process.argv.includes('--export');
const liveCapture = process.argv.includes('--capture');
const fixtureArg = process.argv.find((arg) => arg.startsWith('--fixture='))?.slice('--fixture='.length);
const prepared = fixtureArg ? resolve(fixtureArg) : null;
const requireLiveDirector = process.argv.includes('--live-director');
const requireEditorial = process.argv.includes('--editorial');
const fast = process.argv.includes('--fast');
const adaptive = process.argv.includes('--adaptive');
const evidenceCard = process.argv.includes('--evidence-card');
const retryguard = process.argv.includes('--retryguard');
const savedVersion = process.argv.includes('--saved-v1') ? 1 : process.argv.includes('--saved-v2') ? 2 : null;
const outputArg = process.argv.find((arg) => arg.startsWith('--output-dir='))?.slice('--output-dir='.length);
const outputDir = outputArg ? resolve(outputArg) : null;
const chosenPreset = process.argv.find((arg) => arg.startsWith('--preset='))?.slice('--preset='.length);
const chosenFormat = process.argv.find((arg) => arg.startsWith('--format='))?.slice('--format='.length) ?? 'portrait_9_16';
const dimensions = { portrait_9_16: [1080, 1920], landscape_16_9: [1920, 1080] };
if ((requireLiveDirector && !prepared) || (liveCapture && prepared)) throw new Error('Use --live-director with --fixture and run --capture separately.');
if (retryguard && (!prepared || evidenceCard)) throw new Error('Use --retryguard with a prepared RetryGuard fixture.');
if (savedVersion && !prepared) throw new Error('Use --saved-v1 or --saved-v2 with a fixture that contains the corresponding saved storyboard.');
if (chosenPreset && !['full_project', 'build_update'].includes(chosenPreset)) throw new Error('Choose full_project or build_update.');
if (chosenFormat !== 'both' && !Object.hasOwn(dimensions, chosenFormat)) throw new Error('Choose portrait_9_16, landscape_16_9 or both.');
if (prepared && exportSample && !chosenPreset) {
  for (const preset of ['full_project', 'build_update']) {
    await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [...process.argv.slice(1), `--preset=${preset}`], { stdio: 'inherit' });
      child.once('error', reject);
      child.once('exit', (code) => code === 0 ? resolve() : reject(new Error(preset + ' fixture test failed.')));
    });
  }
  process.exit(0);
}
/** The demo borrows the computer's own voice, which Linux doesn't have. */
const speaks = process.platform !== 'linux';
const profile = await mkdtemp(join(tmpdir(), 'chirp-video-smoke-'));
const fixtureTitle = 'Chirp test fixture garden';
let fixture;
if (liveCapture) {
  const repo = join(profile, 'project'), fixtureDir = join(profile, 'fixture');
  await Promise.all([mkdir(repo), mkdir(fixtureDir)]);
  execFileSync('git', ['init', '-q', repo]);
  await writeFile(join(repo, 'README.md'), '# Chirp synthetic capture test\n');
  await writeFile(join(profile, 'settings.json'), JSON.stringify({ folder: repo, sample: true, toured: true, replay: false }));
  await writeFile(join(fixtureDir, 'package.json'), JSON.stringify({ name: 'chirp-capture-fixture', main: 'fixture.cjs' }));
  const page = '<!doctype html><title>' + fixtureTitle + '</title><body style="background:#fbf19b;color:#15222a;font:28px sans-serif"><h1>Chirp test fixture</h1><p>Local window capture only</p></body>';
  await writeFile(join(fixtureDir, 'fixture.cjs'), `
    const {app,BrowserWindow}=require('electron');
    const {existsSync}=require('node:fs');
    app.whenReady().then(() => {
      const win = new BrowserWindow({title:${JSON.stringify(fixtureTitle)},width:640,height:460});
      win.loadURL('data:text/html,'+encodeURIComponent(${JSON.stringify(page)}));
      setInterval(() => { if (existsSync(${JSON.stringify(join(profile, 'retitle'))})) win.setTitle('another file'); }, 200);
    });
  `);
  fixture = spawn(createRequire(import.meta.url)('electron'), [fixtureDir, `--user-data-dir=${join(profile, 'fixture-profile')}`], { stdio: 'ignore' });
}
const mode = prepared ? [`--video-fixture=${prepared}`, ...(requireLiveDirector ? ['--live-director'] : [])] : liveCapture ? [] : ['--demo'];
const app = spawn(electron, [...(installed ? [] : ['.']), ...(process.platform === 'linux' && process.getuid() === 0 ? ['--no-sandbox'] : []), ...mode, '--remote-debugging-port=0', `--user-data-dir=${profile}`],
  { env: { ...process.env, NODE_OPTIONS: '', CHIRP_DEMO_EXPORT_DIR: exportSample ? profile : '' }, stdio: ['ignore', 'ignore', 'pipe'] });
let error = '';
app.stderr.on('data', (bytes) => { error = (error + bytes.toString()).slice(-4000); });
const sockets = [];
let desk;

function probe(path) {
  try {
    return JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', path], { encoding: 'utf8' })).streams;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function readPixel(path, left, top) {
  try {
    return execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-vf', `format=rgb24,crop=1:1:iw*${left}:ih*${top}`,
      '-frames:v', '1', '-f', 'rawvideo', 'pipe:1']);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function until(label, action, ms = 20000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) {
    const result = await action();
    if (result) return result;
  }
  throw new Error('Timed out waiting for ' + label);
}

async function attach(port, file) {
  const endpoint = await until(file, () => fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json())
    .then((entries) => entries.find((entry) => entry.url.endsWith(file))).catch(() => null));
  const socket = new WebSocket(endpoint.webSocketDebuggerUrl);
  sockets.push(socket);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  const pending = new Map();
  let id = 0;
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    pending.get(message.id)?.resolve(message);
    pending.delete(message.id);
  };
  socket.onclose = () => {
    for (const reply of pending.values()) reply.reject(new Error('The Chirp test window closed.'));
    pending.clear();
  };
  return async (expression) => {
    const message = await new Promise((resolve, reject) => {
      const request = ++id;
      const timer = setTimeout(() => { pending.delete(request); reject(new Error('A Chirp test action timed out.')); }, 270_000);
      pending.set(request, { resolve: (result) => { clearTimeout(timer); resolve(result); },
        reject: (error) => { clearTimeout(timer); reject(error); } });
      socket.send(JSON.stringify({ id: request, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
    });
    if (message.result?.exceptionDetails) throw new Error(message.result.exceptionDetails.exception?.description ?? 'Renderer script failed');
    if (message.error) throw new Error(message.error.message);
    return message.result?.result?.value;
  };
}

try {
  const port = await until('Electron debugging port', () => readFile(join(profile, 'DevToolsActivePort'), 'utf8')
    .then((text) => Number(text.split(/\r?\n/)[0])).catch(() => null));
  if (!prepared) {
    const post = await attach(port, 'index.html');
    await until('companion preload', () => post('typeof chirp !== "undefined"'));
    if (liveCapture) {
      await post(`chirp.send({type:'open-settings'})`);
      const settings = await attach(port, 'settings.html');
      await until('settings preload', () => settings('typeof window.settings !== "undefined"'));
      await settings(`window.settings.send({type:'video-studio'})`);
    } else {
      await until('composer', () => post(`document.querySelector('#bubble')?.dataset.view === 'post-scope'`));
      await post(`chirp.send({type:'post-generate', skip:true, request:{category:'full_project', platform:'linkedin', language:'english', tone:'storytelling'}})`);
      await until('Make video action', () => post(`[...document.querySelectorAll('button')].some(b => b.textContent === 'Make video')`));
      await post(`[...document.querySelectorAll('button')].find(b => b.textContent === 'Make video').click()`);
    }
  }
  desk = await attach(port, 'desk.html');
  await until('video preload', () => desk('typeof videoDesk !== "undefined"'));
  const action = (value) => desk(`videoDesk.send(${JSON.stringify(value)})`);
  if (liveCapture) {
    await until('project library', async () => !(await action({ type: 'state' })).empty);
    const window = await until('synthetic source window', async () => (await action({ type: 'windows' })).windows.find(({ name }) => name === fixtureTitle));
    const started = await action({ type: 'start', id: window.id, region: {
      crop: { x: 0.05, y: 0.1, width: 0.9, height: 0.8 }, mask: { x: 0.55, y: 0.45, width: 0.35, height: 0.35 },
    } });
    assert.equal(started.source, fixtureTitle, started.status);
    const still = await until('approved-source screenshot', async () => (await action({ type: 'still' })).media.find((asset) => asset.kind === 'still'));
    assert.equal(still.review, 'candidate');
    assert.equal((await action({ type: 'approve', id: still.id })).media.find(({ id }) => id === still.id)?.review, 'approved');
    const recorded = await action({ type: 'clip' });
    const clip = recorded.media.find((asset) => asset.kind === 'clip');
    assert.ok(clip && clip.seconds > 5 && clip.seconds <= 8.2, recorded.status);
    const folder = join(profile, 'video-media');
    const project = (await readdir(folder))[0];
    const stillFile = join(folder, project, still.id + '.media');
    const masked = readPixel(stillFile, 0.74, 0.66);
    const outside = readPixel(stillFile, 0.25, 0.66);
    if (masked && outside) {
      assert.ok(masked[0] + masked[1] + masked[2] < 110, 'The mask must darken its region');
      assert.ok(outside[0] + outside[1] + outside[2] > 390, 'The permitted synthetic window must be visible outside the mask');
    }
    const streams = probe(join(folder, project, clip.id + '.media'));
    if (streams) assert.deepEqual(streams.map((stream) => stream.codec_type), ['video']);
    if (process.env.CHIRP_HEY_RECORDING) {
      // The recording says “Hey Chirp, take a screenshot”, and a while later “Hey Chirp, record a clip”.
      for (const asset of (await action({ type: 'state' })).media) await action({ type: 'remove', id: asset.id });
      // An editor names its window after the open file. That must not end the capture.
      await writeFile(join(profile, 'retitle'), '');
      const listening = await action({ type: 'voice', enabled: true });
      assert.ok(listening.listening, listening.status);
      for (const label of ['Screen still', 'Screen clip']) {
        await until(`“Hey Chirp” to save a ${label}`, async () => {
          const { media, listening, status } = await action({ type: 'state' });
          assert.ok(listening, status);
          if (status.startsWith('Heard')) console.log(status);
          return media.some((asset) => asset.label === label);
        }, 45_000);
        console.log(`“Hey Chirp” saved a ${label}.`);
      }
      assert.equal((await action({ type: 'voice', enabled: false })).listening, false);
    }
    fixture.kill();
    await until('capture stops at source loss', async () => !(await action({ type: 'state' })).source);
    console.log(`Approved window capture saved masked still and ${clip.seconds.toFixed(2)}s screen clip, then stopped at source loss.`);
  }
  for (const preset of liveCapture ? [] : chosenPreset ? [chosenPreset] : ['full_project', 'build_update']) {
    assert.equal((await action({ type: 'sample', preset })).preset, preset);
    const generated = await action({ type: savedVersion ? 'state' : 'generate' });
    assert.ok(generated.plan?.beats.length >= 2, generated.status);
    assert.equal(generated.plan.sample, true);
    assert.equal(generated.plan.version, savedVersion ?? 2);
    if (generated.plan.version === 2) {
      assert.equal(generated.plan.hook.beatId, generated.plan.beats[0].id);
      assert.ok(generated.plan.opening.displayTitle);
    }
    if (savedVersion) {
      console.log(`Opened the saved V${savedVersion} storyboard without regenerating it.`);
    } else if (prepared && evidenceCard) {
      assert.equal(generated.plan.director, requireLiveDirector ? 'sarvam-105b' : 'local');
      assert.equal(generated.media.length, 0);
      assert.equal(generated.plan.beats[0].assetId, null);
      assert.match(generated.plan.title, /branchlog/i);
      const lines = generated.plan.beats.map((beat) => beat.spoken ?? beat.line).join(' ');
      assert.doesNotMatch(lines, /Tidepool|84\s*ms|42\s*ms/);
      if (requireEditorial) assert.ok(generated.plan.beats.every((beat) => beat.spoken), generated.status);
      console.log(`${generated.plan.director}: ${lines}`);
    } else if (retryguard) {
      assert.equal(generated.plan.director, requireLiveDirector ? 'sarvam-105b' : 'local');
      assert.equal(generated.media.filter((asset) => asset.kind === 'still').length, 4);
      assert.equal(generated.media.filter((asset) => asset.kind === 'clip').length, 3);
      const shots = generated.plan.beats.flatMap((beat) => beat.shots);
      const picked = shots.map((shot) => ({ ...shot, label: generated.media.find((asset) => asset.id === shot.assetId)?.label }));
      if (preset === 'full_project') {
        assert.ok(generated.plan.beats.some((beat) => beat.role === 'reflection'), 'Use the verified takeaway');
        assert.ok(generated.plan.beats.some((beat) => beat.shots.length > 1), 'Use multiple shots under one line');
        assert.ok(picked.some((shot) => shot.role === 'process'), 'Include an implementation clip');
      }
      assert.ok(picked.every((shot) => generated.media.find((asset) => asset.id === shot.assetId)?.review === 'approved'));
      for (const beat of generated.plan.beats) console.log(`${beat.role}: ${beat.spoken ?? beat.line}`);
      console.log(picked.map((shot) => `${shot.role} / ${shot.label}`).join(' → '));
    } else if (prepared) {
      assert.equal(generated.plan.director, requireLiveDirector ? 'sarvam-105b' : 'local');
      assert.equal(generated.media.filter((asset) => asset.kind === 'still').length, 3);
      assert.equal(generated.media.filter((asset) => asset.kind === 'clip').length, 2);
      const picked = generated.plan.beats.map((beat) => generated.media.find((asset) => asset.id === beat.assetId));
      assert.ok(picked.some((asset) => asset?.kind === 'clip'), 'The director should use at least one provided clip');
      assert.ok(generated.plan.beats.some((beat) => beat.line.includes('passed')), 'The story should include the passing retest');
      if (requireEditorial) {
        assert.ok(generated.plan.beats.some((beat) => beat.spoken && beat.spoken !== beat.line), generated.status);
        for (const beat of generated.plan.beats) console.log(`${beat.delivery}: ${beat.spoken ?? beat.line}`);
      }
      if (adaptive) {
        const clauses = generated.plan.beats.flatMap((beat) => beat.prosody?.clauses ?? []);
        assert.ok(clauses.some((clause) => clause.pace <= 1.35 && clause.pauseAfterMs >= 250), 'Payoff must slow down and hold');
        assert.ok(clauses.some((clause) => clause.pace >= 1.36), 'A setup or transition must keep moving');
      }
      if (preset === 'full_project') assert.match(generated.plan.beats[0].line, /poll|fail/i);
      console.log(`${generated.plan.director}: ${picked.map((asset) => asset?.label ?? 'Evidence card').join(' → ')}`);
    } else {
      const beat = generated.plan.beats[0];
      const other = generated.media.find((asset) => !generated.plan.beats.some((value) => value.assetId === asset.id));
      const edited = await action({ type: 'shot', beatId: beat.id, assetId: other.id });
      assert.equal(edited.plan.beats[0].assetId, other.id);
    }
    if (speaks && (prepared || preset === 'build_update')) await action({ type: 'narration', mode: 'stock' });
    if (fast || adaptive || retryguard && requireLiveDirector) await action({ type: 'align', enabled: true });
    const reviewedPlan = (await action({ type: 'state' })).plan;
    let narrationDuration;
    for (const format of chosenFormat === 'both' ? Object.keys(dimensions) : [chosenFormat]) {
      const selected = await action({ type: 'format', format });
      assert.equal(selected.format, format);
      assert.deepEqual(selected.plan, reviewedPlan, 'Changing formats must not regenerate or edit the storyboard');
      const [width, height] = dimensions[format];
      const result = await action({ type: 'preview' });
      assert.ok(result.preview, result.status);
      assert.ok(result.diagnostics?.beats.length, 'Preview should provide the compiled shot timeline');
      assert.equal(result.diagnostics.format, format);
      if (narrationDuration !== undefined) assert.equal(result.diagnostics.narrationDuration, narrationDuration);
      narrationDuration = result.diagnostics.narrationDuration;
      if (fast) assert.ok(result.syncedReveals > 0, result.status);
      if (fast) console.log(`Speech-synced clip reveals: ${result.syncedReveals}`);
      if (adaptive) {
        assert.ok(result.syncedReveals >= 3, 'Expected both outcome reveals and the numerical payoff on assembled speech timing');
        console.log(`Speech-synced outcomes and metric: ${result.syncedReveals}`);
      }
      const playback = await until('preview playback', () => desk(`(() => {
        const v = document.querySelector('video[src^="chirp-video://preview/"]');
        return v?.readyState >= 2 && [v.videoWidth,v.videoHeight,v.duration,v.webkitAudioDecodedByteCount];
      })()`));
      assert.deepEqual(playback.slice(0, 2), [width * 2 / 3, height * 2 / 3]);
      assert.ok(playback[2] > 0.8 && playback[2] <= (fast ? 28 : 60));
      console.log(`${preset}: ${prepared ? 'directed' : 'edited'} and decoded ${playback[0]}×${playback[1]}, ${playback[2].toFixed(1)}s`);
      if ((prepared || preset === 'build_update') && exportSample) {
        const destination = join(profile, 'Chirp-Tidepool-Sample.mp4');
        const exported = await action({ type: 'export' });
        assert.match(exported.status, /^Exported /);
        assert.ok((await stat(destination)).size > 1000);
        const streams = probe(destination);
        if (streams) {
          const video = streams.find((stream) => stream.codec_type === 'video');
          const audio = streams.find((stream) => stream.codec_type === 'audio');
          assert.deepEqual([video.width, video.height, video.r_frame_rate], [width, height, '30/1']);
          if (speaks) assert.ok(audio, 'Narrated export must contain audio');
          console.log('MP4 codecs: ' + streams.map((stream) => stream.codec_name).join(' and '));
        }
        const name = (evidenceCard ? 'Branchlog' : retryguard ? 'RetryGuard' : 'Tidepool') + (savedVersion === 1 ? '-V1' : '');
        if (outputDir) await mkdir(outputDir, { recursive: true });
        const suffix = chosenFormat === 'both' || format === 'landscape_16_9' ? `-${format === 'landscape_16_9' ? '16x9' : '9x16'}` : '';
        const output = prepared || outputDir ? join(outputDir ?? profile, `${name}-${preset}${suffix}.mp4`) : destination;
        if (output !== destination) await copyFile(destination, output);
        if (outputDir) {
          const used = new Set(result.diagnostics.beats.flatMap((beat) => beat.shots.flatMap((shot) => [shot.assetId, shot.facecamId])));
          await writeFile(join(outputDir, `${name}-${preset}${suffix}.json`), JSON.stringify({
            plan: reviewedPlan, timeline: result.diagnostics, syncedReveals: result.syncedReveals, streams,
            media: generated.media.map(({ id, label, review, expiresAt, eventId, relation }) => ({
              id, label, review, eventId, relation, selection: used.has(id) ? 'rendered' : review !== 'approved' ?
                'requires approval' : expiresAt && Date.parse(expiresAt) <= Date.now() ? 'expired' : 'no compiled shot needed this asset',
            })),
          }, null, 2) + '\n');
        }
        console.log(`Exported and decoded ${width}×${height} sample. ${output}`);
      }
    }
  }
} catch (failure) {
  if (desk) console.error(await desk('[document.querySelector("#status")?.textContent, ...[...document.querySelectorAll("summary")].map((s) => s.textContent)].join(" | ")').catch(() => ''));
  if (error) console.error(error);
  throw failure;
} finally {
  for (const socket of sockets) socket.close();
  app.kill();
  fixture?.kill();
  const gone = await until('Chirp to quit', () => app.exitCode !== null || app.signalCode !== null, 15_000).catch(() => false);
  if (!gone) { app.kill('SIGKILL'); console.error('Chirp did not quit.'); process.exitCode = 1; }
}
