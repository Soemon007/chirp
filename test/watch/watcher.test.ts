import { renameSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProjectWatcher, type WatcherOptions } from '../../src/watch/watcher';
import { sleep, TestRepo } from './helpers';

const active: ProjectWatcher[] = [];
afterEach(() => active.splice(0).forEach((w) => w.stop()));

async function watching(r: TestRepo, opts: WatcherOptions = {}) {
  const w = new ProjectWatcher(r.path, { pollMs: 50, burstEdits: 4, burstQuietMs: 700, ...opts });
  active.push(w);
  const seen: string[] = [];
  const errors: Error[] = [];
  w.on('activity', (a) => seen.push(a.trigger));
  w.on('error', (e) => errors.push(e));
  await w.start();
  return { w, seen, errors };
}

describe('ProjectWatcher', () => {
  it('reports the first and later commits', async () => {
    const r = new TestRepo();
    const { seen } = await watching(r);
    r.commit('first');
    await vi.waitFor(() => expect(seen).toEqual(['commit']), 3000);
    r.commit('second');
    await vi.waitFor(() => expect(seen).toEqual(['commit', 'commit']), 3000);
  });

  it('ignores amend, checkout, merge and reset', async () => {
    const r = new TestRepo();
    const root = r.commit('root');
    r.git('checkout', '-q', '-b', 'side');
    r.commit('side work', { 's.txt': '1' });
    r.git('checkout', '-q', 'main');
    const { seen } = await watching(r);
    r.git('commit', '-q', '--amend', '--allow-empty', '-m', 'root again');
    await sleep(200);
    r.git('reset', '-q', '--hard', root);
    await sleep(200);
    r.git('merge', '-q', 'side');
    await sleep(200);
    r.git('checkout', '-q', '--detach', root);
    await sleep(300);
    expect(seen).toEqual([]);
  });

  it('notices a commit hidden behind a later checkout', async () => {
    const r = new TestRepo();
    r.commit('root');
    r.git('branch', 'other');
    const { seen } = await watching(r, { pollMs: 1000 });
    r.commit('one');
    r.commit('two');
    r.git('checkout', '-q', 'other');
    r.git('merge', '-q', 'main');
    await vi.waitFor(() => expect(seen).toEqual(['commit']), 4000);
  });

  it('reports a burst of edits once it goes quiet, not ignored files', async () => {
    const r = new TestRepo();
    r.commit('root', { '.gitignore': 'logs/\n', 'src/a.ts': '0' });
    const { seen } = await watching(r);
    for (let i = 0; i < 8; i++) {
      r.write(`logs/${i}.txt`, 'x');
      r.write(`node_modules/${i}.js`, 'x');
      r.write('src/a.ts', `${i}`); // one save as far as the debounce is concerned
    }
    await sleep(1700);
    expect(seen).toEqual([]);
    for (let i = 0; i < 5; i++) r.write(`src/f${i}.ts`, 'x');
    await vi.waitFor(() => expect(seen).toEqual(['edit-burst']), 4000);
  });

  it('does not take a checkout for a burst', async () => {
    const r = new TestRepo();
    r.commit('root');
    r.git('checkout', '-q', '-b', 'side');
    r.commit('many', Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`f${i}.ts`, 'x'])));
    r.git('checkout', '-q', 'main');
    const { seen } = await watching(r);
    r.git('checkout', '-q', 'side');
    await sleep(1600);
    expect(seen).toEqual([]);
  });

  it('reports a missing folder once', async () => {
    const r = new TestRepo();
    r.commit('root');
    const { errors } = await watching(r);
    renameSync(r.path, `${r.path}-moved`);
    await vi.waitFor(() => expect(errors).toHaveLength(1), 3000);
    await sleep(200);
    expect(errors).toHaveLength(1);
    renameSync(`${r.path}-moved`, r.path);
  });
});
