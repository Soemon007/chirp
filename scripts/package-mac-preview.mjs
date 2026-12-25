/** Builds release/Chirp Preview.app for Apple silicon: the character with made-up content, no key or project needed. */
import { packager } from '@electron/packager';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const stage = 'release/stage';
await rm('release', { recursive: true, force: true });
await mkdir(stage, { recursive: true });
await cp('dist', `${stage}/dist`, { recursive: true, filter: (p) => !p.endsWith('.map') && !p.endsWith('.tgz') });
// npm leaves the macOS glass add-on out on other systems, so fetch the one the lock file names.
const lock = JSON.parse(await readFile('package-lock.json', 'utf8')).packages['node_modules/electron-liquid-glass'];
const tarball = `release/${JSON.parse(execFileSync('npm', ['pack', `electron-liquid-glass@${lock.version}`, '--json', '--pack-destination', 'release'], { encoding: 'utf8' }))[0].filename}`;
if (`sha512-${createHash('sha512').update(await readFile(tarball)).digest('base64')}` !== lock.integrity) throw new Error('The glass add-on is not the one in package-lock.json');
execFileSync('tar', ['xzf', tarball, '-C', 'release']);
await cp('release/package/prebuilds/darwin-arm64/node.napi.armv8.node', `${stage}/dist/glass.node`);
await cp('release/package/LICENSE', `${stage}/dist/glass.LICENSE`);
await writeFile(`${stage}/package.json`, JSON.stringify({ name: 'chirp-preview', productName: 'Chirp Preview', version, main: 'dist/main.js', preview: true }));

const [out] = await packager({
  dir: stage, out: 'release', name: 'Chirp Preview', platform: 'darwin', arch: 'arm64',
  electronVersion: JSON.parse(await readFile('node_modules/electron/package.json', 'utf8')).version,
  appBundleId: 'dev.chirp.preview', icon: 'scripts/icon.icns', prune: false, asar: { unpack: '**/*.node' },
  extendInfo: {
    LSUIElement: true, // lives in the menu bar, not the Dock
    NSMicrophoneUsageDescription: 'Chirp listens only while you answer a question. The preview never keeps or sends what you say.',
  },
  // Apple silicon only runs signed code; this is a local signature, not a Developer ID.
  ...(process.platform === 'darwin' ? { osxSign: { identity: '-', identityValidation: false } } : {}),
});
console.log(out);
