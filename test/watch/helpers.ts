import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach } from 'vitest';

process.env.GIT_AUTHOR_NAME = process.env.GIT_COMMITTER_NAME = 'Test User';
process.env.GIT_AUTHOR_EMAIL = process.env.GIT_COMMITTER_EMAIL = 'me@example.com';
process.env.GIT_CONFIG_GLOBAL = process.platform === 'win32' ? 'NUL' : '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';

const dirs: string[] = [];
afterEach(async () => {
  // Windows must get a turn to release fs.watch handles and finish Git child-process callbacks.
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true, maxRetries: 40, retryDelay: 200 })));
});

export class TestRepo {
  readonly path: string;
  constructor(init = true) {
    this.path = realpathSync(mkdtempSync(join(tmpdir(), 'chirp test ')));
    dirs.push(this.path);
    if (init) this.git('init', '-q', '-b', 'main');
  }
  git(...args: string[]): string {
    return execFileSync('git', args, { cwd: this.path, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  }
  write(path: string, text: string): void {
    mkdirSync(dirname(join(this.path, path)), { recursive: true });
    writeFileSync(join(this.path, path), text);
  }
  commit(subject: string, files: Record<string, string> = {}, ...extra: string[]): string {
    for (const [p, t] of Object.entries(files)) this.write(p, t);
    this.git('add', '-A');
    this.git('commit', '-q', '--allow-empty', '-m', subject, ...extra);
    return this.git('rev-parse', 'HEAD');
  }
}

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
