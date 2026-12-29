import { build } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';

await rm('dist', { recursive: true, force: true });
await mkdir('dist/renderer', { recursive: true });

const node = { bundle: true, platform: 'node', format: 'cjs', target: 'node22', external: ['electron'], sourcemap: true };
await Promise.all([
  build({ ...node, entryPoints: ['src/main/main.ts'], outfile: 'dist/main.js' }),
  build({ ...node, entryPoints: ['src/main/preload.ts'], outfile: 'dist/preload.js' }),
  build({ ...node, entryPoints: ['src/main/studio-preload.ts'], outfile: 'dist/studio-preload.js' }),
  build({ ...node, entryPoints: ['src/main/video-preload.ts'], outfile: 'dist/video-preload.js' }),
  build({ ...node, entryPoints: ['src/main/settings-preload.ts'], outfile: 'dist/settings-preload.js' }),
  build({ ...node, entryPoints: ['src/cli.ts'], outfile: 'dist/cli.js' }),
  build({ bundle: true, platform: 'browser', format: 'iife', target: 'chrome130', sourcemap: true,
    entryPoints: ['src/renderer/ui.ts'], outfile: 'dist/renderer/ui.js' }),
  build({ bundle: true, platform: 'browser', format: 'iife', target: 'chrome130', sourcemap: true,
    entryPoints: ['src/studio/studio.ts'], outfile: 'dist/studio/studio.js' }),
  build({ bundle: true, platform: 'browser', format: 'iife', target: 'chrome130', sourcemap: true,
    entryPoints: ['src/settings/settings.ts'], outfile: 'dist/settings/settings.js' }),
  build({ bundle: true, platform: 'browser', format: 'iife', target: 'chrome130', sourcemap: true,
    entryPoints: ['src/video/desk.ts'], outfile: 'dist/video/desk.js' }),
]);
for (const f of ['settings.html', 'settings.css']) await cp(`src/settings/${f}`, `dist/settings/${f}`);
await cp('src/studio/studio.html', 'dist/studio/studio.html');
for (const f of ['desk.html', 'desk.css', 'tour.css']) await cp(`src/video/${f}`, `dist/video/${f}`);
await cp('src/renderer', 'dist/renderer', { recursive: true, filter: (p) => !p.endsWith('.ts') });
// Next to each page, because their security rules only allow files from there.
for (const page of ['renderer', 'settings', 'video']) await cp('src/shared/theme.css', `dist/${page}/theme.css`);
