/** Runs the whole brain once on any repo: node dist/cli.js [repoPath] [--mock] [--since N] */
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { MockBrain, NUDGE_THRESHOLD, SarvamBrain } from './core/brain';
import { loadApiKey } from './core/config';
import { SarvamClient, SarvamError } from './core/sarvam';
import { xLength } from './core/xlength';
import { X_LIMIT, type Brain } from './shared/types';
import { collectContext } from './watch/git';

const USAGE = 'Usage: node dist/cli.js [repoPath] [--mock] [--since N]   (N = how many recent commits to read)';

function makeBrain(mock: boolean): Brain {
  if (mock) return new MockBrain();
  const key = loadApiKey([process.cwd(), join(__dirname, '..')]);
  if (!key) {
    throw new Error('No Sarvam key found. Put SARVAM_API_KEY=... in a .env file here, or run with --mock to try it without one.');
  }
  return new SarvamBrain(new SarvamClient(key));
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { mock: { type: 'boolean', default: false }, since: { type: 'string' }, help: { type: 'boolean', short: 'h' } },
  });
  if (values.help) return console.log(USAGE);
  const maxCommits = values.since === undefined ? undefined : Number(values.since);
  if (maxCommits !== undefined && !(Number.isInteger(maxCommits) && maxCommits > 0)) throw new Error(USAGE);

  const brain = makeBrain(values.mock);
  const repo = resolve(positionals[0] ?? '.');
  // 'commit' and not 'forced', so that the decision is really asked.
  const ctx = await collectContext(repo, { trigger: 'commit', since: null, maxCommits });
  console.log(`Project   ${ctx.projectName} (${ctx.branch ?? 'no branch'})${brain.isMock ? '   [mock, no model]' : ''}`);
  console.log(`Context   ${ctx.commits.length} commits, ${ctx.changedFiles.length} files, ${JSON.stringify(ctx).length} characters`);

  const { nudge, probability } = await brain.decide(ctx);
  console.log(`${brain.isMock ? 'Decision ' : 'Prism    '} ${probability.toFixed(2)} (${nudge ? 'would nudge' : 'would stay quiet'}, threshold ${NUDGE_THRESHOLD})`);

  const line = await brain.line(ctx);
  console.log(`Line      ${line}`);

  const speech = await brain.speak(line);
  if (speech) {
    const file = join(await mkdtemp(join(tmpdir(), 'chirp-')), 'line.mp3');
    await writeFile(file, Buffer.from(speech.base64, 'base64'));
    console.log(`Audio     ${file}`);
  } else {
    console.log('Audio     none');
  }

  const drafts = await brain.draft(ctx);
  console.log(`\n--- X (${xLength(drafts.x)}/${X_LIMIT}) ---\n${drafts.x}`);
  console.log(`\n--- LinkedIn (${drafts.linkedin.split(/\s+/).length} words) ---\n${drafts.linkedin}`);
  console.log(`\nBased on  ${drafts.sourceCommits.join(', ') || 'no specific commits'}`);
}

main().catch((e: unknown) => {
  console.error(e instanceof SarvamError ? `${e.friendly}\n(${e.message})` : e instanceof Error ? e.message : String(e));
  process.exitCode = 1;
});
