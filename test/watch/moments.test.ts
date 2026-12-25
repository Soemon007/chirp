import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { Moment } from '../../src/shared/types';
import { biggestChange, EditClock, findUndone, isResultsPath, MomentSpotter, readNumbers } from '../../src/watch/moments';
import { recentChanges } from '../../src/watch/git';
import { TestRepo } from './helpers';

const MIN = 60_000;
const lines = (n: number, word = 'line') => Array.from({ length: n }, (_, i) => `${word} ${i}`).join('\n') + '\n';

describe('time on a file', () => {
  it('counts the gaps between saves, but not the breaks', () => {
    const c = new EditClock();
    for (const at of [0, 10, 20, 90, 100]) c.note('a.ts', at * MIN);
    expect(c.spent('a.ts')).toEqual({ minutes: 30, saves: 5 });
    c.forget('a.ts');
    expect(c.spent('a.ts')).toEqual({ minutes: 0, saves: 0 });
  });
});

describe('results files', () => {
  it('knows them by name', () => {
    for (const p of ['results.json', 'out_metrics.csv', 'eval/run1.json', 'data/benchmark-2.txt', 'model/scores.md']) expect([p, isResultsPath(p)]).toEqual([p, true]);
    for (const p of ['src/result.ts', 'package.json', 'node_modules/results.json', 'evaluate.py', 'secrets/results.json', 'retrieval.json']) expect([p, isResultsPath(p)]).toEqual([p, false]);
  });

  it('reads numbers from each format', () => {
    expect([...readNumbers('m.json', '{"epoch":3,"val":{"f1_score":0.8}}')]).toEqual([['epoch', '3'], ['val.f1_score', '0.8']]);
    expect([...readNumbers('m.csv', 'epoch,acc\n1,0.5\n2,0.75\n')]).toEqual([['epoch', '2'], ['acc', '0.75']]);
    expect(readNumbers('m.txt', 'Test accuracy: 91.2%\nloss = 0.31').get('Test accuracy')).toBe('91.2%');
    expect(readNumbers('m.json', '{"half":').size).toBe(0);
  });

  it('picks a metric over a counter and over an unknown number', () => {
    const at = (o: object) => readNumbers('m.json', JSON.stringify(o));
    expect(biggestChange(at({ epoch: 1, foo: 1, val_acc: 0.81234 }), at({ epoch: 9, foo: 50, val_acc: 0.87 }))).toEqual({ name: 'val acc', before: '0.8123', after: '0.87' });
    expect(biggestChange(at({ acc: 0.8 }), at({ acc: 0.8001 }))).toBeUndefined();
    expect(biggestChange(at({ epoch: 1 }), at({ epoch: 2 }))).toBeUndefined();
  });
});

describe('undone work', () => {
  it('sees a git revert, a manual return and a dropped file', async () => {
    const r = new TestRepo();
    r.commit('Start', { 'a.ts': lines(10), 'b.ts': 'x\n' });
    r.commit('Poll every minute', { 'a.ts': lines(20, 'poll') });
    r.git('revert', '--no-edit', 'HEAD');
    expect(findUndone(await recentChanges(r.path), 1)).toMatchObject({ kind: 'reverted', file: 'a.ts', abandoned: 'Poll every minute' });

    r.commit('Add a cache', { 'cache.ts': lines(40) });
    r.commit('Something else', { 'b.ts': 'y\n' });
    expect(findUndone(await recentChanges(r.path), 1)).toBeNull();
    r.git('rm', '-q', 'cache.ts');
    r.commit('Simplify');
    expect(findUndone(await recentChanges(r.path), 1)).toMatchObject({ file: 'cache.ts', abandoned: 'Add a cache' });
  });

  it('leaves small toggles alone', async () => {
    const r = new TestRepo();
    r.commit('Start', { 'a.ts': 'debug = false\n' });
    r.commit('Debug on', { 'a.ts': 'debug = true\n' });
    r.commit('Debug off', { 'a.ts': 'debug = false\n' });
    expect(findUndone(await recentChanges(r.path), 1)).toBeNull();
  });
});

describe('MomentSpotter', () => {
  it('asks about a file that took long, once it is committed', async () => {
    const r = new TestRepo();
    const start = r.commit('Start', { 'a.ts': '1\n' });
    let now = 0;
    const s = new MomentSpotter(r.path, () => {}, 0, () => now);
    for (let i = 0; i < 14; i++) { now = i * 10 * MIN; s.saved(['a.ts']); }
    const next = r.commit('Fix the alerts', { 'a.ts': '2\n' });
    expect(await s.committed(start)).toMatchObject({ kind: 'struggle', file: 'a.ts', minutes: 130, subject: 'Fix the alerts' });
    r.commit('Again', { 'a.ts': '3\n' });
    expect(await s.committed(next)).toBeNull(); // the clock started over
  });

  it('compares results with the committed ones, then with the last run', async () => {
    const r = new TestRepo();
    r.commit('Start', { 'results.json': '{"accuracy":0.71}' });
    const found: Moment[] = [];
    const s = new MomentSpotter(r.path, (m) => found.push(m), 10);
    const run = (text: string) => { writeFileSync(join(r.path, 'results.json'), text); s.saved(['results.json']); };
    run('{"accuracy":0.5}');
    run('{"accuracy":0.84}'); // same run, still writing
    await vi.waitFor(() => expect(found).toEqual([{ kind: 'results', file: 'results.json', metric: { name: 'accuracy', before: '0.71', after: '0.84' } }]), 3000);
    run('{"accuracy":0.9}');
    await vi.waitFor(() => expect(found[1]).toMatchObject({ metric: { before: '0.84', after: '0.9' } }), 3000);
    s.stop();
  });
});
