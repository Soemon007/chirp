import { build } from 'esbuild';
import { copyFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const sparse = process.argv.includes('--evidence-card');
const output = resolve(process.argv.slice(2).find((arg) => !arg.startsWith('--')) ??
  join(root, 'smoke', sparse ? 'Chirp-Evidence-Card-Test' : 'Chirp-Director-Test'));
const bundle = await build({
  absWorkingDir: root, entryPoints: ['src/video/build-fixture.ts'], platform: 'node', target: 'node22',
  format: 'esm', bundle: true, write: false,
});
const content = Buffer.from(bundle.outputFiles[0].contents).toString('base64');
const { buildVideoFixture, buildEvidenceCardFixture } = await import('data:text/javascript;base64,' + content);
try {
  if (sparse) await buildEvidenceCardFixture(output);
  else {
    await buildVideoFixture(output);
    await copyFile(join(root, 'docs', 'Chirp-Director-Test-Case.md'), join(output, 'TEST-CASE.md'));
  }
  console.log('Prepared Director inputs in ' + output);
} catch (error) {
  if (error.code === 'EEXIST') throw new Error('The fixture folder already exists. Choose a new output folder.');
  throw error;
}
