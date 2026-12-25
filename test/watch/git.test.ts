import { symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { collectContext, gitAvailable, headHash, isRepo } from '../../src/watch/git';
import { TestRepo } from './helpers';

const subjects = (c: { commits: { subject: string }[] }) => c.commits.map((x) => x.subject);

describe('collectContext', () => {
  it('works in a repo with no commits', async () => {
    const r = new TestRepo();
    r.write('staged file.ts', 'hello\n');
    r.git('add', '-A');
    r.write('new.ts', 'x\n');
    const c = await collectContext(r.path, { trigger: 'forced' });
    expect(await gitAvailable()).toBe(true);
    expect(await headHash(r.path)).toBeNull();
    expect(c.commits).toEqual([]);
    expect(c.branch).toBe('main');
    expect(c.changedFiles).toEqual(['staged file.ts', 'new.ts']);
    expect(c.diffExcerpt).toContain('+hello');
  });

  it('works outside git', async () => {
    const r = new TestRepo(false);
    r.write('README.md', '# Hi\n');
    r.write('src/a.ts', '1');
    r.write('node_modules/x/i.js', '1');
    r.write('.env', 'KEY=1');
    const c = await collectContext(r.path, { trigger: 'forced' });
    expect(await isRepo(r.path)).toBe(false);
    expect(c).toMatchObject({ commits: [], branch: null, readmeExcerpt: '# Hi' });
    expect([...c.changedFiles].sort()).toEqual(['README.md', 'src/a.ts']);
  });

  it('reads the root commit, odd paths, totals and body', async () => {
    const r = new TestRepo();
    const hash = r.commit('first: héllo', { 'my file.ts': 'a\nb\n', 'src/नमस्ते.ts': 'c\n' }, '-m', 'Body line\n\nmore');
    const c = await collectContext(r.path, { trigger: 'commit' });
    expect(c.commits).toHaveLength(1);
    expect(c.commits[0]).toMatchObject({
      hash, subject: 'first: héllo', body: 'Body line\n\nmore', filesChanged: 2, insertions: 3, deletions: 0,
    });
    expect(Object.keys(c.commits[0]!)).not.toContain('email');
    expect(new Date(c.commits[0]!.date).getTime()).toBeGreaterThan(0);
    expect(c.changedFiles).toEqual(['my file.ts', 'src/नमस्ते.ts']);
    expect(c.diffExcerpt).toContain('+c');
    expect(c.uncommittedStat).toBe('');
  });

  it('honours since, and falls back when it is unknown', async () => {
    const r = new TestRepo();
    const hashes = [1, 2, 3, 4, 5, 6, 7].map((n) => r.commit(`c${n}`, { 'a.txt': `${n}\n` }));
    const get = async (since: string | null, maxCommits?: number) =>
      subjects(await collectContext(r.path, { trigger: 'commit', since, maxCommits }));
    expect(await get(hashes[4]!)).toEqual(['c7', 'c6']);
    expect(await get(hashes[6]!)).toEqual([]);
    expect(await get(null)).toEqual(['c7', 'c6', 'c5', 'c4', 'c3']);
    expect(await get('f'.repeat(40), 2)).toEqual(['c7', 'c6']);
    expect(await get('--output=x', 1)).toEqual(['c7']);
    r.git('commit', '-q', '--amend', '-m', 'c7b');
    expect(await get(hashes[6]!, 1)).toEqual(['c7b']);
  });

  it('leaves out secrets, lockfiles, binaries and generated files', async () => {
    const r = new TestRepo();
    r.commit('all', {
      '.env': 'TOKEN=hunter2\n', 'app.ts': 'ok\n', 'package-lock.json': 'LOCK\n', 'dist/b.js': 'DIST\n',
      'x.min.js': 'MINI\n', 'pic.bin': 'BIN\0\0', 'long.txt': 'L'.repeat(900) + '\n',
    });
    r.git('mv', '.env', 'plain.txt');
    r.commit('rename');
    r.write('.env', 'TOKEN=hunter3\n');
    r.write('big.txt', 'line of text\n'.repeat(3000));
    r.git('add', 'big.txt');
    const c = await collectContext(r.path, { trigger: 'edit-burst' });
    expect(c.diffExcerpt).toContain('+ok');
    expect(c.diffExcerpt).not.toMatch(/hunter|LOCK|DIST|MINI|BIN|LLLL/);
    expect(c.diffExcerpt.length).toBeLessThanOrEqual(6000);
    expect(c.changedFiles).not.toContain('.env');
    expect(c.changedFiles).not.toContain('plain.txt');
    expect(c.uncommittedStat).toContain('big.txt | +3000 -0');
    expect(c.uncommittedStat).not.toContain('.env');
  });

  it('handles merges, renames and a detached HEAD', async () => {
    const r = new TestRepo();
    const root = r.commit('root', { 'old name.txt': 'a\nb\nc\nd\n' });
    r.git('checkout', '-q', '-b', 'side');
    r.git('mv', 'old name.txt', 'new name.txt');
    r.commit('rename it');
    r.git('checkout', '-q', 'main');
    r.commit('on main', { 'm.txt': 'm\n' });
    r.git('merge', '-q', '--no-ff', '-m', 'merge side', 'side');
    r.git('checkout', '-q', '--detach');
    const c = await collectContext(r.path, { trigger: 'commit', since: root });
    expect(c.branch).toBeNull();
    expect(subjects(c)).toHaveLength(3);
    expect(c.commits[0]!.subject).toBe('merge side');
    expect(c.commits.find((x) => x.subject === 'rename it')).toMatchObject({ filesChanged: 1, insertions: 0 });
    expect(c.changedFiles).toContain('new name.txt');
  });

  it("drops teammates' pulled commits when the user has their own", async () => {
    const r = new TestRepo();
    const root = r.commit('root');
    r.commit('theirs', {}, '--author=Mate <mate@example.com>');
    expect(subjects(await collectContext(r.path, { trigger: 'commit', since: root }))).toEqual(['theirs']);
    r.commit('mine');
    expect(subjects(await collectContext(r.path, { trigger: 'commit', since: root }))).toEqual(['mine']);
  });

  it('stays inside a chosen subfolder', async () => {
    const r = new TestRepo();
    r.commit('both', { 'app/in.ts': 'inside\n', 'outside.ts': 'outside\n' });
    r.write('app/in.ts', 'edited\n');
    r.write('outside.ts', 'outside2\n');
    const c = await collectContext(join(r.path, 'app'), { trigger: 'commit' });
    expect(c.changedFiles).toEqual(['in.ts']);
    expect(c.diffExcerpt).toContain('+inside');
    expect(c.diffExcerpt).toContain('+edited');
    expect(c.diffExcerpt).not.toContain('outside');
  });

  it('does not run programs configured by the repo or write the index', async () => {
    const r = new TestRepo();
    r.commit('a', { 'a.txt': 'a\n', '.gitattributes': '*.txt diff=evil\n' });
    r.git('config', 'diff.external', 'touch pwned; true');
    r.git('config', 'diff.evil.textconv', 'touch pwned; cat');
    r.git('config', 'core.fsmonitor', 'touch pwned; true');
    r.write('a.txt', 'b\n');
    const c = await collectContext(r.path, { trigger: 'forced' });
    expect(c.diffExcerpt).toContain('+b');
    expect(c.changedFiles).not.toContain('pwned');
  });

  it.skipIf(process.platform === 'win32')('does not follow a symlinked README', async () => {
    const other = new TestRepo(false);
    other.write('secret', 'private');
    const r = new TestRepo();
    symlinkSync(join(other.path, 'secret'), join(r.path, 'README.md'));
    expect((await collectContext(r.path, { trigger: 'forced' })).readmeExcerpt).toBe('');
  });
});
