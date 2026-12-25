/** Runs the whole brain once on any repo: node dist/cli.js [repoPath] [--mock] [--since N] [--language english] [--asked N] [--unposted N] */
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

const USAGE = 'Usage: node dist/cli.js [repoPath] [--mock] [--since N] [--language hinglish|english] [--asked N] [--unposted N]\n  --since     how many recent commits to read\n  --asked     nudges already ignored; 0 is friendly, 3 is fed up\n  --unposted  commits since the last post, for lines that count them';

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
    options: { mock: { type: 'boolean', default: false }, since: { type: 'string' },
      language: { type: 'string', default: 'hinglish' }, asked: { type: 'string', default: '0' }, unposted: { type: 'string' }, help: { type: 'boolean', short: 'h' } },
  });
  if (values.help) return console.log(USAGE);
  const maxCommits = values.since === undefined ? undefined : Number(values.since);
  if (maxCommits !== undefined && !(Number.isInteger(maxCommits) && maxCommits > 0)) throw new Error(USAGE);

  const { language } = values;
  const asked = Number(values.asked);
  const unposted = values.unposted === undefined ? null : Number(values.unposted);
  if ((language !== 'hinglish' && language !== 'english') || !Number.isInteger(asked) || (unposted !== null && !Number.isInteger(unposted))) throw new Error(USAGE);

  const brain = makeBrain(values.mock);
  const repo = resolve(positionals[0] ?? '.');
  // 'commit' and not 'forced', so that the decision is really asked.
  const ctx = await collectContext(repo, { trigger: 'commit', since: null, maxCommits });
  console.log(`Project   ${ctx.projectName} (${ctx.branch ?? 'no branch'})${brain.isMock ? '   [mock, no model]' : ''}`);
  console.log(`Context   ${ctx.commits.length} commits, ${ctx.changedFiles.length} files, ${JSON.stringify(ctx).length} characters`);

  const { nudge, probability } = await brain.decide(ctx);
  console.log(`${brain.isMock ? 'Decision ' : 'Prism    '} ${probability.toFixed(2)} (${nudge ? 'would nudge' : 'would stay quiet'}, threshold ${NUDGE_THRESHOLD})`);

  const line = await brain.line(ctx, { language, asked, unposted });
  console.log(`Line      ${line.text}`);
  if (line.spoken !== line.text) console.log(`Spoken    ${line.spoken}`);

  const speech = await brain.speak(line, language);
  if (speech) {
    const file = join(await mkdtemp(join(tmpdir(), 'chirp-')), 'line.mp3');
    await writeFile(file, Buffer.from(speech.base64, 'base64'));
    console.log(`Audio     ${file}`);
  } else {
    console.log('Audio     none');
  }

  const drafts = await brain.draft(ctx);
  for (const [name, post] of Object.entries(drafts.posts)) {
    if (!post) { console.log(`\n--- ${name}: could not be written ---`); continue; }
    console.log(`\n--- X, ${name} (${xLength(post.x)}/${X_LIMIT}) ---\n${post.x}`);
    console.log(`\n--- LinkedIn, ${name} (${post.linkedin.split(/\s+/).length} words) ---\n${post.linkedin}`);
  }
  console.log(`\nBased on  ${drafts.sourceCommits.join(', ') || 'no specific commits'}`);
}

main().catch((e: unknown) => {
  console.error(e instanceof SarvamError ? `${e.friendly}\n(${e.message})` : e instanceof Error ? e.message : String(e));
  process.exitCode = 1;
});
