import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
const ps = (f, ...a) => { try { return execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', f, ...a]).toString().trim(); } catch (e) { return 'ERR ' + String(e.stderr).slice(0, 300); } };
const shot = (n) => { const o = ps('scripts/shot.ps1', n); if (o) console.log(o); console.log(`IMG ${n} ${readFileSync(`${n}.jpg`).toString('base64')}`); };
const P = mkdtempSync(join(tmpdir(), 'look-')); mkdirSync(join(P, 'proj')); execFileSync('git', ['init', '-q', join(P, 'proj')]);
writeFileSync(join(P, 'settings.json'), JSON.stringify({ folder: join(P, 'proj'), sample: true, toured: true, replay: false }));
console.log('view', ps('scripts/wall.ps1'));
const app = spawn(createRequire(import.meta.url)('electron'), ['.', '--remote-debugging-port=9333', `--user-data-dir=${P}`], { stdio: 'inherit' });
async function page(f) {
  for (let i = 0; i < 60; i++) {
    try {
      const e = (await (await fetch('http://127.0.0.1:9333/json')).json()).find((x) => x.url.endsWith(f));
      if (e) { const w = new WebSocket(e.webSocketDebuggerUrl); await new Promise((r) => { w.onopen = r; }); return (x) => new Promise((r) => { w.onmessage = (m) => r(JSON.parse(m.data).result?.result?.value); w.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: x, awaitPromise: true, returnByValue: true } })); }); }
    } catch {}
    await sleep(300);
  }
  throw new Error(`no ${f}`);
}
const main = await page('index.html'); await sleep(3500);
await main("chirp.send({type:'wake'})"); await sleep(3000); shot('b-bubble');
await main("chirp.send({type:'write-post'})"); await sleep(3000); shot('d-post');
await main("chirp.send({type:'close'})"); await sleep(1000);
await main("chirp.send({type:'open-settings'})"); const st = await page('settings.html'); await sleep(3000); shot('f-settings');
await main("chirp.send({type:'wake'})"); await sleep(2500); shot('g-both');
await main("chirp.send({type:'close'})"); await sleep(1000);
await st("window.settings.send({type:'video-studio'})"); const vd = await page('desk.html'); await sleep(2500); await vd("document.querySelector('.tour-close').click()"); await sleep(800); shot('h-studio');
app.kill(); process.exit(0);
