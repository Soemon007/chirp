import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { MemoryStore } from '../memory/store';
import { DemoPostClient, seedDemoPosts } from '../posts/demo';
import { PostService } from '../posts/service';
import { fixtureDatabase, type FixtureDraft, type VideoFixture } from './fixture';
import { VideoLibrary } from './library';
import type { MediaRelation, Preset } from './types';

const run = promisify(execFile);
const presets: Preset[] = ['full_project', 'build_update'];
const resultMoment = 2;
const files = [
  { file: '01-polling-baseline.png', label: 'Polling baseline: whole tide feed', view: 'baseline', phase: 'failure', relation: 'illustration' },
  { file: '02-polling-test-fails.mp4', label: 'Polling refresh test runs and fails', view: 'fail', phase: 'failure', relation: 'proof' },
  { file: '03-stale-entry-cache.png', label: 'Cache decision: refresh stale entries', view: 'cache', phase: 'change', relation: 'illustration' },
  { file: '04-cached-retest-passes.mp4', label: 'Cached refresh reruns the same test and passes', view: 'pass', phase: 'change', relation: 'proof' },
  { file: '05-benchmark.png', label: 'Comparable benchmark: 84 ms to 42 ms', view: 'bench', phase: 'change', relation: 'proof' },
] as const satisfies ReadonlyArray<{ file: string; label: string; view: string; phase: string; relation: MediaRelation }>;

type View = typeof files[number]['view'];

function filters(view: View, font: string) {
  const ink = '0xf1f5f3', faint = '0xaac1c2', gold = '0xffc173', mint = '0x85e5c8', red = '0xf8a092';
  const box = (x: number, y: number, w: number, h: number, color: string, when?: string) =>
    `drawbox=x=${x}:y=${y}:w=${w}:h=${h}:color=${color}:t=fill${when ? `:enable='${when}'` : ''}`;
  const text = (value: string, x: number, y: number, size: number, color = ink, when?: string) =>
    `drawtext=fontfile='${font}':text='${value}':x=${x}:y=${y}:fontsize=${size}:fontcolor=${color}${when ? `:enable='${when}'` : ''}`;
  const frame = [
    box(48, 48, 864, 504, '0x1b2b32'), box(48, 48, 864, 4, mint),
    text('TIDEPOOL   /   SYNTHETIC TEST FIXTURE', 86, 83, 22, mint),
    box(86, 134, 788, 2, '0x4b656c'),
  ];
  if (view === 'baseline' || view === 'cache') {
    const baseline = view === 'baseline';
    return [...frame,
      text(baseline ? 'Polling refresh' : 'Cached refresh', 86, 169, 54),
      text(baseline ? 'Fetch the entire tide feed' : 'Keep the latest tide forecast', 86, 247, 32, faint),
      box(86, 322, 788, 154, '0x101a20'),
      text(baseline ? '01   Read harbour fixtures' : '01   Read cached forecast', 112, 352, 25),
      text(baseline ? '02   Replace every entry' : '02   Refresh stale entries only', 112, 410, 25, gold),
    ].join(',');
  }
  if (view === 'bench') {
    return [...frame, text('Forecast refresh time', 86, 169, 49),
      text('Same harbour fixture and timing method', 86, 245, 26, faint),
      text('Polling', 86, 322, 29), box(282, 324, 382, 28, gold), text('84 ms', 688, 315, 32, gold),
      text('Cached', 86, 411, 29), box(282, 413, 191, 28, mint), text('42 ms', 498, 404, 32, mint),
      text('Lower elapsed time is better', 86, 491, 22, faint),
    ].join(',');
  }
  const pass = view === 'pass';
  return [...frame, text(pass ? 'Rerun the refresh test' : 'Run the refresh test', 86, 168, 50),
    text(pass ? 'Version 2   /   stale-entry cache' : 'Version 1   /   whole-feed polling', 86, 243, 26, faint),
    box(86, 311, 788, 176, '0x101a20'), text('refresh.test.ts   /   harbour fixture', 115, 345, 29),
    text('RUNNING', 115, 410, 39, gold, `lt(t,${resultMoment})`),
    text(pass ? 'PASS' : 'FAIL', 115, 410, 39, pass ? mint : red, `gte(t,${resultMoment})`),
    text(pass ? 'same test passes' : 'refresh exceeds expected time', 285, 424, 23, faint, `gte(t,${resultMoment})`),
  ].join(',');
}

export async function buildVideoFixture(output: string) {
  const winFonts = join(process.env.WINDIR ?? 'C:/Windows', 'Fonts');
  const font = [join(winFonts, 'segoeui.ttf'), '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    '/System/Library/Fonts/Supplemental/Arial.ttf'].find(existsSync);
  if (!font) throw new Error('A Segoe UI, DejaVu Sans, or Arial system font is needed to regenerate the test footage.');
  const media = join(output, 'inputs');
  await mkdir(dirname(output), { recursive: true });
  await mkdir(output);
  await mkdir(media);
  const ffmpeg = async (...args: string[]) => {
    try { await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', '-n', ...args], { cwd: dirname(font), windowsHide: true }); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new Error('Install FFmpeg and add it to PATH to regenerate this fixture.');
      throw error;
    }
  };
  const store = new MemoryStore(join(output, fixtureDatabase));
  try {
    const projectId = seedDemoPosts(store);
    const service = new PostService(store, projectId, new DemoPostClient(), '#BuildInPublic');
    const drafts = {} as Record<Preset, FixtureDraft>;
    const events = store.postEvents(projectId, { limit: 15 });
    const library = new VideoLibrary(store, projectId, output);
    const assets: object[] = [];

    for (const item of files) {
      const isClip = item.file.endsWith('.mp4');
      const path = join(media, item.file);
      const graph = filters(item.view, basename(font));
      const duration = isClip ? 5 : 0;
      await ffmpeg('-f', 'lavfi', '-i', 'color=c=0x10191f:s=960x600:r=30', '-vf', graph, '-an',
        ...(isClip ? ['-t', String(duration), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart']
          : ['-frames:v', '1', '-c:v', 'png', '-threads', '1']), path);
      const posterPath = join(media, item.file.replace(/\.[^.]+$/, '.poster.jpg'));
      await ffmpeg(...(isClip ? ['-ss', '3'] : []), '-i', path, '-vf', 'scale=480:-2', '-frames:v', '1', '-q:v', '3', posterPath);
      const poster = await readFile(posterPath);
      const sourceBytes = await readFile(path);
      const mime = isClip ? 'video/mp4' : 'image/png';
      const reveal = isClip ? { at: resultMoment, words: item.view === 'pass' ? ['passed', 'passes', 'pass'] : ['failed', 'fails', 'fail'] } : undefined;
      const asset = await library.save(sourceBytes, { bytes: new Uint8Array(), poster: 'data:image/jpeg;base64,' + poster.toString('base64'),
        seconds: duration }, { kind: isClip ? 'clip' : 'still', mime, label: item.label, origin: 'sample', reveal }, () => true);
      const event = events.find((value) => value.title.startsWith(item.phase === 'failure' ? 'Polling' : 'Cached'));
      if (!event) throw new Error('The fixture’s matching development event is missing.');
      store.linkVideoAsset(projectId, asset.id, event.id, item.relation);
      assets.push({ id: asset.id, input: 'inputs/' + item.file, poster: 'inputs/' + basename(posterPath), event: event.title,
        relation: item.relation, media: asset.kind, seconds: duration, sha256: asset.checksum, reveal });
    }
    for (const preset of presets) {
      const result = await service.start({ category: preset, platform: 'linkedin', language: 'english', tone: 'storytelling' }, true);
      if (result.kind !== 'ready' || !result.draft.revisionId) throw new Error('Could not prepare the ' + preset + ' draft.');
      const draft = service.videoSource(result.id, result.draft.revisionId);
      drafts[preset] = { planId: draft.planId, draftId: draft.draftId };
    }
    const fixture: VideoFixture = { version: 1, projectId, drafts };
    await writeFile(join(output, 'fixture.json'), JSON.stringify({ ...fixture, assets }, null, 2) + '\n');
  } finally { store.close(); }
}

/** A separate project with a verified technical story and an empty asset library. */
export async function buildEvidenceCardFixture(output: string) {
  await mkdir(dirname(output), { recursive: true });
  await mkdir(output);
  const store = new MemoryStore(join(output, fixtureDatabase));
  try {
    const projectId = store.project({ root: 'Branchlog', scope: '' });
    const text = 'Branchlog indexes Git commits as checkpoints.';
    const outcome = 'Each completed checkpoint appears in the project timeline.';
    const hash = 'c'.repeat(40), when = '2026-12-01T11:00:00.000Z';
    store.enable(projectId, { head: null, roots: [] });
    store.discovered(projectId, [hash], [hash]);
    store.completeCommit(projectId, { hash, parents: [], subject: 'Show indexed checkpoints', body: '', authoredAt: when, committedAt: when }, [],
      [{ id: 'check', source: 'artifact', ref: 'test/checkpoint.test.ts', excerpt: outcome }], {
        aspects: [{ key: 'index', name: 'Indexer', description: 'Indexes commit checkpoints.', paths: ['src/indexer.ts'] }],
        events: [{ key: 'index', title: 'Index a checkpoint', aspects: ['index'], questions: [], claims: [
          { kind: 'approach', summary: text, detail: '', status: 'confirmed', confidence: 'high', evidence: ['check'],
            approach: { phase: 'introduced', rationale: null }, experiment: null, metric: null, outcome: null },
          { kind: 'outcome', summary: outcome, detail: '', status: 'confirmed', confidence: 'high', evidence: ['check'],
            approach: null, experiment: null, metric: null, outcome: 'success' },
        ] }], relations: [],
      });
    const service = new PostService(store, projectId, { async chat(options) {
      const data = JSON.parse(options.user);
      if (options.schema?.name === 'chirp_post_plan') return JSON.stringify({
        theme: 'Branchlog checkpoint indexing', audience: 'Developers', hook: '', question: '', hashtags: [],
        items: data.sources.filter((fact: { text: string }) => [text, outcome].includes(fact.text)).map((fact: { entity_id: string; text: string }) =>
          ({ source: fact.entity_id, beat: fact.text === text ? 'approaches' : 'outcomes' })),
      });
      if (options.schema?.name === 'chirp_post_draft') return JSON.stringify({ text: `${text}\n\n${outcome}` });
      return JSON.stringify({ supported: true, reason: '', used_sources: data.facts.map((fact: { entity_id: string }) => fact.entity_id) });
    } }, '');
    const aspectId = store.aspects(projectId)[0]!.id;
    const post = await service.start({ category: 'technical_deep_dive', aspectId, platform: 'linkedin', language: 'english', tone: 'conversational' }, true);
    if (post.kind !== 'ready' || !post.draft.revisionId) throw new Error('Could not prepare the Branchlog technical draft.');
    const draft = { planId: post.id, draftId: post.draft.revisionId };
    await mkdir(join(output, 'video-media', projectId), { recursive: true });
    await writeFile(join(output, 'fixture.json'), JSON.stringify({ version: 1, projectId,
      drafts: { full_project: draft, build_update: draft } } satisfies VideoFixture, null, 2) + '\n');
  } finally { store.close(); }
}
