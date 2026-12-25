import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { Badge, hideFromGit, showToGit, type BadgeRecord } from '../../src/main/badge';
import { isNoisePath } from '../../src/watch/git';
import { TestRepo } from '../watch/helpers';

const ICON = 'Icon\r';

// Windows does not allow the name at all.
it.skipIf(process.platform === 'win32')('hides only the icon file from Git, and leaves the exclude file as it was', async () => {
  const repo = new TestRepo();
  const exclude = join(repo.path, '.git', 'info', 'exclude');
  mkdirSync(join(repo.path, '.git', 'info'), { recursive: true });
  writeFileSync(exclude, 'mine.txt'); // no newline at the end
  repo.write(ICON, '');
  repo.write('Icons/a.svg', 'x');
  expect(await hideFromGit(repo.path)).toBe(exclude);
  await hideFromGit(repo.path); // twice changes nothing more
  expect(repo.git('status', '--porcelain', '-uall')).toBe('?? Icons/a.svg');
  showToGit(exclude);
  expect(readFileSync(exclude, 'utf8')).toBe('mine.txt\n');
});

it('works from a folder inside the repository and outside any', async () => {
  const repo = new TestRepo();
  mkdirSync(join(repo.path, 'app'));
  expect(await hideFromGit(join(repo.path, 'app'))).toBe(join(repo.path, '.git', 'info', 'exclude'));
  expect(await hideFromGit(new TestRepo(false).path)).toBeNull();
});

it('does not count the icon as work', () => {
  expect([isNoisePath(ICON), isNoisePath(`${ICON}/`), isNoisePath('src/Icon.tsx')]).toEqual([true, true, false]);
});

it.runIf(process.platform === 'darwin')('puts the icon on and takes it off again', async () => {
  let record: BadgeRecord | null = null;
  const repo = new TestRepo();
  repo.commit('Start', { 'a.txt': 'a' });
  const icon = join(repo.path, ICON);
  const badge = (backups: string) => new Badge({ get: () => record, set: (r) => { record = r; } }, join(process.cwd(), 'src/renderer/assets/folder.png'), backups);
  const b = badge(new TestRepo(false).path);
  const fork = () => execFileSync('/bin/cat', [`${icon}/..namedfork/rsrc`], { maxBuffer: 1e8 }).toString('base64');

  await b.on(repo.path);
  expect(existsSync(icon)).toBe(true);
  expect(repo.git('status', '--porcelain')).toBe('');
  await b.on(null);
  expect([existsSync(icon), record]).toEqual([false, null]);

  // A folder with an icon of its own gets that one back.
  execFileSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e', `ObjC.import('AppKit'); function run([f, p]) { $.NSWorkspace.sharedWorkspace.setIconForFileOptions($.NSImage.alloc.initWithContentsOfFile(p), f, 0) }`, repo.path, join(process.cwd(), 'src/renderer/assets/tray@3x.png')]);
  const own = fork();
  await b.on(repo.path);
  expect(fork()).not.toBe(own);
  b.off();
  expect(fork()).toBe(own);
}, 60_000);
