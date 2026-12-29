/**
 * Builds an app that starts with a double-click.
 *   node scripts/package/package.mjs preview    release/…/Chirp Preview.app: made-up content, no key or project needed
 *   node scripts/package/package.mjs mac        release/Chirp-darwin-arm64/Chirp.app, which scripts/package/dmg.sh signs and wraps up
 *   node scripts/package/package.mjs win        release/Chirp-win32-x64/Chirp.exe, which scripts/package/installer.nsi wraps up
 */
import { packager } from '@electron/packager';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const kind = process.argv[2];
if (!['preview', 'mac', 'win'].includes(kind)) throw new Error('Say what to build: preview, mac or win');
const preview = kind === 'preview';
const name = preview ? 'Chirp Preview' : 'Chirp';

const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const stage = 'release/stage';
await rm(stage, { recursive: true, force: true });
await mkdir(stage, { recursive: true });
await cp('dist', `${stage}/dist`, { recursive: true, filter: (p) => !p.endsWith('.map') && !p.endsWith('.tgz') && !p.endsWith('cli.js') });
await writeFile(`${stage}/package.json`, JSON.stringify({ name: preview ? 'chirp-preview' : 'chirp', productName: name, version, main: 'dist/main.js', ...(preview ? { preview: true } : {}) }));

const [out] = await packager({
  dir: stage, out: 'release', name, prune: false, asar: true, overwrite: true,
  ...(process.env.CHIRP_ELECTRON_ZIPS ? { electronZipDir: process.env.CHIRP_ELECTRON_ZIPS } : {}),
  electronVersion: JSON.parse(await readFile('node_modules/electron/package.json', 'utf8')).version,
  ...(preview ? {
    platform: 'darwin', arch: 'arm64', appBundleId: 'dev.chirp.preview', icon: 'scripts/package/icon.icns',
    extendInfo: {
      LSUIElement: true, // lives in the menu bar, not the Dock
      NSMicrophoneUsageDescription: 'Chirp listens only while you answer a question. The preview never keeps or sends what you say.',
    },
    // Apple silicon only runs signed code; this is a local signature, not a Developer ID.
    ...(process.platform === 'darwin' ? { osxSign: { identity: '-', identityValidation: false } } : {}),
  } : kind === 'mac' ? {
    platform: 'darwin', arch: 'arm64', appBundleId: 'dev.chirp.app', icon: 'scripts/package/icon.icns', appCategoryType: 'public.app-category.productivity',
    extendInfo: {
      LSUIElement: true, // lives in the menu bar, not the Dock
      NSMicrophoneUsageDescription: 'Chirp listens while you answer a question, and for “Hey Chirp” while you have that turned on.',
      NSSpeechRecognitionUsageDescription: 'Chirp uses this Mac’s own speech recognition for “Hey Chirp”. What you say stays on this Mac.',
    },
  } : {
    platform: 'win32', arch: 'x64', icon: 'scripts/package/icon.ico',
    win32metadata: { CompanyName: 'Chirp', FileDescription: 'Chirp', ProductName: 'Chirp' },
  }),
});
console.log(out);
