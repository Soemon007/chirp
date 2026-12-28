import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ChatOptions } from '../../src/core/sarvam';
import { Diary } from '../../src/main/diary';
import { MemoryDiary } from '../../src/main/memory-diary';
import { MemoryAnalyzer } from '../../src/memory/analyze';
import { frontier, locate, newCommits, readCommit, seedContext, snapshot } from '../../src/memory/git';
import { MemoryStore } from '../../src/memory/store';
import type { Claim, MemoryQuestion } from '../../src/memory/types';
import { MemoryWorker } from '../../src/memory/worker';
import { TestRepo } from './helpers';

const baseClaim = {
  kind: 'approach', summary: 'Replaced the queue with a worker pool', detail: 'Dispatch uses a pool.',
  status: 'inferred', confidence: 'medium', evidence: ['commit'], metric: null, outcome: null,
  approach: { phase: 'introduced', rationale: null }, experiment: null,
} satisfies Claim;

const ask = {
  text: 'What led you to replace the queue with a worker pool?', purpose: 'clarify',
  significance: 4, story: 3, uncertainty: 4, missingContext: 4, novelty: 4, claimIndex: 0,
};

describe('project memory', () => {
  it('starts from the selected tree and recovers commits across branches and reversions', async () => {
    const repo = new TestRepo();
    const base = repo.commit('Start', { 'backend/README.md': 'Queue service\n', 'out/secret.txt': 'OUTSIDE_SCOPE\n' });
    repo.git('checkout', '-qb', 'old');
    const old = repo.commit('Old work', { 'backend/old.txt': 'Old work' });
    repo.git('checkout', '-q', 'main');
    const project = await locate(join(repo.path, 'backend'));
    const first = await snapshot(project);
    expect(first.head).toBe(base);
    expect(first.tips).toEqual(expect.arrayContaining([base, old]));
    const initial = await seedContext(project, base);
    expect(initial.paths).toEqual(['backend/README.md']);
    expect(JSON.stringify(initial)).not.toContain('OUTSIDE_SCOPE');

    repo.git('checkout', '-qb', 'feature');
    const firstNew = repo.commit('Try a pool', { 'backend/queue.ts': 'const strategy = "pool";\n', 'out/secret.txt': 'OUTSIDE_SCOPE\nx\n' });
    repo.git('checkout', '-q', 'main');
    const secondNew = repo.commit('Measure the queue', { 'backend/metrics.json': '{"latency": 42}\n' });
    repo.git('merge', '--no-ff', '-m', 'Integrate the pool', 'feature');
    const merge = repo.git('rev-parse', 'HEAD');
    repo.git('revert', '--no-edit', '-m', '1', merge);
    const revert = repo.git('rev-parse', 'HEAD');
    const latest = await snapshot(project);
    const hashes = await newCommits(project, frontier(latest), frontier(first));
    expect(hashes).toHaveLength(4);
    expect(hashes.slice(0, 2)).toEqual(expect.arrayContaining([firstNew, secondNew]));
    expect(hashes.slice(2)).toEqual([merge, revert]);
    expect(await newCommits(project, frontier(latest), frontier(latest))).toEqual([]);
    const change = await readCommit(project, merge);
    expect(change.commit.parents).toEqual([secondNew, firstNew]);
    expect(change.changes.map((file) => file.path)).toEqual(['backend/queue.ts']);
    expect(change.evidence[1]?.excerpt).toContain('const strategy');
    const reversal = await readCommit(project, revert);
    expect(reversal.evidence[0]?.excerpt).toContain(merge);
  }, 25_000);

  it('persists an event, asks once, and restores the prior claim when its correction is forgotten', async () => {
    const repo = new TestRepo();
    repo.commit('Start queue', { 'README.md': 'A queue service.\n', 'queue.ts': 'export const pool = false;\n' });
    const location = await locate(repo.path);
    const baseline = await snapshot(location);
    const file = join(repo.path, '.git', 'test-memory.sqlite');
    let store = new MemoryStore(file);
    const id = store.project(location);
    let wakeDone: (() => void) | undefined;
    const calls: string[] = [];
    const questions: MemoryQuestion[] = [];
    let invalid = false;
    const workerFor = () => new MemoryWorker({
      store, project: id, location, language: () => 'english', intervalMs: 60_000,
      changed: () => wakeDone?.(),
      question: async (q) => { if (store.questionShown(id, q.id)) questions.push(q); },
      client: {
        async chat(options: ChatOptions) {
          const kind = options.schema!.name;
          calls.push(kind);
          expect(options.user).not.toContain('sr-test01234567890123456');
          expect(options.user).not.toContain('SHOULD_NOT_SEND');
          if (kind === 'chirp_aspects') return JSON.stringify({
            aspects: [{ key: 'queue', name: 'Queue', description: 'Job dispatch and processing.', paths: ['queue.ts'] }],
          });
          if (kind === 'chirp_reply') return JSON.stringify({
            claims: [{ ...baseClaim, kind: 'learning', summary: 'A bounded pool reduced contention', evidence: ['answer'] }],
            aspects: ['queue'],
            resolution: 'correct', correction: 'The queue remained in place and gained a bounded worker pool.',
          });
          if (invalid) { invalid = false; return 'invalid JSON'; }
          return JSON.stringify({
            aspects: [],
            events: [{ key: 'pool', title: 'Introduce a worker pool', aspects: ['queue'], claims: [baseClaim], questions: [ask] }],
            relations: [],
          });
        },
      },
    });
    let worker = workerFor();
    const step = () => new Promise<void>((resolve) => { wakeDone = resolve; worker.wake(); });
    try {
      expect(store.state(id).enabled).toBe(false);
      await step();
      expect(calls).toEqual([]);
      worker.stop();
      const legacy = new Diary(join(repo.path, '.git', 'legacy-diary.json'));
      legacy.add({ kind: 'logged', commit: null, question: '', evidence: '', answer: 'A note from before memory.' });
      legacy.posted([legacy.all()[0]!.id]);
      const diary = () => new MemoryDiary(store, id, join(repo.path, '.git', 'posters'), [], () => {});
      diary().import('legacy', legacy.all());
      diary().import('legacy', legacy.all());
      expect(diary().all()).toEqual(legacy.all());

      store.enable(id, { head: baseline.head, roots: frontier(baseline) });
      const siblingScope = store.project({ ...location, scope: 'another-folder' });
      expect(store.state(siblingScope).enabled).toBe(false);
      expect(store.events(siblingScope)).toEqual([]);
      const hash = repo.commit('Introduce a worker pool', {
        'queue.ts': 'const apiKey = "sr-test01234567890123456";\nexport const pool = true;\n',
        '.env': 'SHOULD_NOT_SEND=1\n',
      });
      worker = workerFor();
      await step();
      expect(calls).toEqual(['chirp_aspects', 'chirp_commit']);
      expect(questions).toHaveLength(1);
      const q = questions[0]!;
      expect(q.commit).toBe(hash);
      const event = store.events(id).find((item) => item.commit === hash)!;
      const claim = event.claims[0]!;
      expect(event.aspects[0]?.name).toBe('Queue');
      expect(claim.evidenceSources[0]?.ref).toBe(hash);
      expect(store.approaches(id)[0]?.current).toBe(true);

      worker.stop();
      store.close();
      store = new MemoryStore(file);
      worker = workerFor();
      await step();
      expect(calls).toEqual(['chirp_aspects', 'chirp_commit']);
      expect(questions).toHaveLength(1);
      const answer = 'The queue stayed. I found a bounded pool reduced contention.';
      diary().add({ kind: 'logged', commit: hash, question: q.text, evidence: '', answer }, q.id);
      await step();
      expect(calls.at(-1)).toBe('chirp_reply');
      expect(store.approaches(id)[0]?.claim.status).toBe('corrected');
      expect(store.claimHistory(id, 'approach', claim.id)?.original.summary).toBe(baseClaim.summary);
      expect(store.events(id).flatMap((item) => item.reflections)).toContain(answer);
      const saved = diary().all().find((entry) => entry.answer === answer)!;
      diary().forget(saved.id);
      expect(store.approaches(id)[0]?.claim.status).toBe('inferred');
      expect(store.events(id).flatMap((item) => item.reflections)).not.toContain(answer);

      const retryHash = repo.commit('Retry analysis', { 'queue.ts': 'export const pool = true;\nexport const limit = 4;\n' });
      invalid = true;
      await step();
      expect(store.nextCommit(id)?.hash).toBe(retryHash);
      expect(store.events(id).filter((item) => item.commit === retryHash)).toHaveLength(0);
      store.retry(id);
      await step();
      expect(store.nextCommit(id)).toBeNull();
      expect(store.events(id).filter((item) => item.commit === retryHash)).toHaveLength(1);
      expect(questions).toHaveLength(1);
    } finally {
      worker.stop();
      store.close();
    }
  }, 40_000);

  it('retains uncertainty and rejects unsupported claims', async () => {
    const metric = { kind: 'metric', summary: 'Latency was 42 ms', detail: '', status: 'observed', confidence: 'high', approach: null, experiment: null,
      evidence: ['results'], metric: { name: 'latency', value: 42, unit: 'ms', conditions: 'local benchmark' }, outcome: null };
    const analyzer = new MemoryAnalyzer({ chat: async () => JSON.stringify({
      aspects: [], relations: [],
      events: [{
        key: 'bench', title: 'Evaluate queue', aspects: [], questions: [],
        claims: [
          metric,
          { ...metric, summary: 'A second benchmark measured 99 ms', metric: { ...metric.metric, value: 99 } },
          { ...baseClaim, kind: 'outcome', status: 'observed', outcome: 'success', evidence: ['results'] },
          { ...baseClaim, kind: 'learning', evidence: ['results'] },
          { ...baseClaim, evidence: ['fabricated'] },
        ],
      }],
    }) });
    const result = await analyzer.commit({ paths: ['results.json'], changes: [], history: {}, language: 'english', partial: false,
      commit: { hash: 'fixture', parents: [], authoredAt: '', committedAt: '', subject: '', body: '' },
      evidence: [{ id: 'results', ref: 'results.json', source: 'artifact', excerpt: '{"latency_ms":42}' }] });
    expect(result.events[0]?.claims.map((claim) => [claim.kind, claim.status])).toEqual([['metric', 'observed'], ['outcome', 'unresolved']]);
  });
});
