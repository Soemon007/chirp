import { execFile } from 'node:child_process';
import { open, readdir, lstat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import type { ActivityContext, CommitInfo, Trigger } from '../shared/types';
import { isSensitivePath } from '../core/redact';

const TIMEOUT_MS = 15_000;
const MAX_BUFFER = 8 * 1024 * 1024;
const DIFF_CAP = 6000;
const DIFF_FILE_CAP = 1800;
const README_CAP = 1500;
const MAX_LINE = 400;
const MAX_FILES = 100;
const MAX_NEW_COMMITS = 50;
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

/** The watched repo is not fully trusted, so config that can run programs is switched off. */
const SAFE_CONFIG = [
  'core.fsmonitor=false',
  'core.quotepath=false',
  'log.showSignature=false',
  'log.showRoot=true',
  'color.ui=false',
].flatMap((c) => ['-c', c]);
const DIFF_FLAGS = ['--no-ext-diff', '--no-textconv', '--ignore-submodules=dirty', '-M', '--src-prefix=a/', '--dst-prefix=b/'];

interface GitResult {
  /** Exit code, or -1 when git is missing, timed out or was killed. */
  code: number;
  stdout: string;
  truncated?: boolean;
}

function gitEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' };
  // Set when Chirp is launched from a git hook; they would point us at another repo.
  for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_PREFIX', 'GIT_EXTERNAL_DIFF']) delete env[key];
  return env;
}

/** Never rejects. Output beyond the buffer limit is cut and reported as success. */
export function git(cwd: string, args: string[], input?: string, localOnly = false): Promise<GitResult> {
  return new Promise((done) => {
    try {
      const child = execFile(
        'git',
        ['-C', resolve(cwd), '--no-pager', ...SAFE_CONFIG, ...args],
        // Not the repo itself: Windows looks in the working directory first, so a git.exe there would run.
        { cwd: homedir(), env: { ...gitEnv(), ...(localOnly && { GIT_NO_LAZY_FETCH: '1' }) },
          windowsHide: true, timeout: TIMEOUT_MS, maxBuffer: MAX_BUFFER, encoding: 'utf8' },
        (err, stdout) => {
          const code = (err as { code?: unknown } | null)?.code;
          if (!err || code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') done({ code: 0, stdout, ...(err && { truncated: true }) });
          else done({ code: typeof code === 'number' ? code : -1, stdout });
        },
      );
      child.stdin?.on('error', () => {}); // git may exit before reading everything
      child.stdin?.end(input ?? '');
    } catch {
      done({ code: -1, stdout: '' });
    }
  });
}

async function ask(cwd: string, args: string[]): Promise<string | null> {
  const r = await git(cwd, args);
  return r.code === 0 ? r.stdout.trim() : null;
}

export async function gitAvailable(): Promise<boolean> {
  return (await git(process.cwd(), ['--version'])).code === 0;
}

export async function isRepo(repoPath: string): Promise<boolean> {
  return (await ask(repoPath, ['rev-parse', '--is-inside-work-tree'])) === 'true';
}

/** null when there are no commits, it is not a repo, or git failed. */
export async function headHash(repoPath: string): Promise<string | null> {
  return (await ask(repoPath, ['rev-parse', '--verify', '-q', 'HEAD^{commit}'])) || null;
}

export async function commitExists(repoPath: string, hash: string): Promise<boolean> {
  return isHash(hash) && (await git(repoPath, ['cat-file', '-e', `${hash}^{commit}`])).code === 0;
}

const isHash = (s: string): boolean => /^[0-9a-f]{7,64}$/i.test(s);

/** Generated or vendored content: true for paths that say nothing about what the user built. */
export function isNoisePath(path: string): boolean {
  return (
    /(^|\/)(\.git|node_modules|dist|build|out|coverage|vendor|target|__pycache__|\.venv|venv|\.next|\.cache)\//i.test(path) ||
    /(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini|Icon\r)\/?$/i.test(path)
  );
}

function isDiffNoise(path: string): boolean {
  return (
    isNoisePath(path) ||
    /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|bun\.lockb?|go\.sum|[^/]+\.lock)$/i.test(path) ||
    /\.(min\.(js|css|mjs)|map|snap|svg)$/i.test(path)
  );
}

interface FileStat {
  path: string;
  /** Previous path when renamed. */
  oldPath?: string;
  added: number;
  deleted: number;
  binary: boolean;
}

/** Parses `--numstat -z`. A rename is `a\td\t` NUL old NUL new; anything else is `a\td\tpath`. */
function parseNumstat(raw: string): FileStat[] {
  const out: FileStat[] = [];
  const parts = raw.split('\0');
  for (let i = 0; i < parts.length; i++) {
    const m = /^\n?(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(parts[i]!);
    if (!m) continue;
    const stat = { added: Number(m[1]) || 0, deleted: Number(m[2]) || 0, binary: m[1] === '-' };
    if (m[3]) out.push({ path: m[3], ...stat });
    else out.push({ oldPath: parts[++i] ?? '', path: parts[++i] ?? '', ...stat });
  }
  return out.filter((f) => f.path);
}

const isPrivate = (f: FileStat): boolean =>
  isSensitivePath(f.path) || (f.oldPath !== undefined && isSensitivePath(f.oldPath));

type Commit = CommitInfo & { email: string; files: FileStat[] };

async function readCommits(cwd: string, range: string[], scope: string[]): Promise<Commit[]> {
  const format = '--format=%x1e%H%x1f%h%x1f%aI%x1f%ae%x1f%s%x1f%b%x1f';
  const r = await git(cwd, ['log', '-z', '--numstat', '--encoding=UTF-8', format, ...DIFF_FLAGS, ...range, ...scope]);
  if (r.code !== 0) return [];
  const commits: Commit[] = [];
  for (const record of r.stdout.split('\x1e').slice(1)) {
    const [hash, shortHash, date, email, subject, body, ...rest] = record.split('\x1f');
    if (!hash || !shortHash || rest.length === 0) continue;
    const files = parseNumstat(rest.join('\x1f'));
    commits.push({
      hash, shortHash, date: date ?? '', email: email ?? '', subject: subject ?? '', body: (body ?? '').trim(),
      filesChanged: files.length,
      insertions: files.reduce((n, f) => n + f.added, 0),
      deletions: files.reduce((n, f) => n + f.deleted, 0),
      files,
    });
  }
  return commits;
}

/** One commit with the state of each file before and after it. Null is "not there". */
export interface Change {
  hash: string;
  shortHash: string;
  subject: string;
  files: { path: string; from: string | null; to: string | null; added: number; deleted: number }[];
}

/** The last commits, newest first, with file states, so that a return to an earlier state can be seen. */
export async function recentChanges(repoPath: string, max = 60): Promise<Change[]> {
  const r = await git(repoPath, ['log', `-${max}`, '--no-merges', '--raw', '--numstat', '--no-abbrev', '--no-renames', '--relative',
    '--encoding=UTF-8', '--no-ext-diff', '--no-textconv', '-z', '--format=%x1e%H%x1f%h%x1f%s%x1f', 'HEAD', '--']);
  if (r.code !== 0) return [];
  const blob = (h: string) => (/^0+$/.test(h) ? null : h);
  return r.stdout.split('\x1e').slice(1).flatMap((record) => {
    const [hash, shortHash, subject, rest] = record.split('\x1f');
    if (!hash || !shortHash || rest === undefined) return [];
    const lines = new Map(parseNumstat(rest).map((f) => [f.path, f]));
    const files = [...rest.matchAll(/:\d+ \d+ ([0-9a-f]+) ([0-9a-f]+) [A-Z]\d*\0([^\0]+)/g)].map(([, from, to, path]) => ({
      path: path!, from: blob(from!), to: blob(to!), added: lines.get(path!)?.added ?? 0, deleted: lines.get(path!)?.deleted ?? 0,
    }));
    return [{ hash, shortHash, subject: subject ?? '', files }];
  });
}

/** A file as it was last committed, or null. */
export async function fileAtHead(repoPath: string, path: string): Promise<string | null> {
  const r = await git(repoPath, ['show', '--no-textconv', `HEAD:./${path}`]);
  return r.code === 0 ? r.stdout : null;
}

async function commitsSince(cwd: string, since: string | null, max: number, scope: string[]): Promise<Commit[]> {
  const known =
    since !== null && isHash(since) &&
    (await git(cwd, ['merge-base', '--is-ancestor', since, 'HEAD'])).code === 0;
  if (!known) return readCommits(cwd, [`-${max}`, 'HEAD'], scope);
  const commits = await readCommits(cwd, [`-${MAX_NEW_COMMITS}`, `${since}..HEAD`], scope);
  // Teammates' commits that arrived through a pull are not the user's to post about.
  const me = await ownEmail(cwd);
  const mine = commits.filter((c) => c.email.toLowerCase() === me);
  return mine.length > 0 ? mine : commits;
}

/** How many commits the user has made since `since`; null when that can't be told. */
export async function countOwnCommits(repoPath: string, since: string): Promise<number | null> {
  if (!(await commitExists(repoPath, since))) return null;
  const email = await ownEmail(repoPath);
  const who = email ? ['--fixed-strings', `--author=<${email}>`] : [];
  const out = await ask(repoPath, ['rev-list', '--count', '--no-merges', '-i', ...who, `${since}..HEAD`, '--']);
  return out === null || !/^\d+$/.test(out) ? null : Number(out);
}

async function ownEmail(cwd: string): Promise<string | undefined> {
  return /<([^>]*)>/.exec((await ask(cwd, ['var', 'GIT_AUTHOR_IDENT'])) ?? '')?.[1]?.toLowerCase();
}

/** Cuts at a line end, so that half a secret can never slip past the redactor. */
function cutAtLine(text: string, cap: number): string {
  if (text.length <= cap) return text;
  const end = text.lastIndexOf('\n', cap);
  return end > 0 ? text.slice(0, end) : '';
}

const dropLongLines = (text: string): string =>
  text.split('\n').map((l) => (l.length > MAX_LINE ? `${/^[-+ ]/.exec(l)?.[0] ?? ''}[long line]` : l)).join('\n');

/** `command` is everything before the pathspecs, e.g. ['diff', 'HEAD']. */
async function patch(cwd: string, command: string[], files: FileStat[], relative: string[]): Promise<string> {
  const wanted = files
    .filter((f) => !f.binary && !isPrivate(f) && !isDiffNoise(f.path) && f.added + f.deleted <= 5000)
    .slice(0, 20); // keeps the command line under the Windows limit
  if (wanted.length === 0) return '';
  const specs = wanted.flatMap((f) => (f.oldPath ? [f.oldPath, f.path] : [f.path]));
  const r = await git(cwd, ['--literal-pathspecs', ...command, '-p', '-U2', ...DIFF_FLAGS, ...relative, '--', ...specs]);
  if (r.code !== 0) return '';
  return r.stdout
    .split(/^(?=diff --git )/m)
    .filter((s) => s.startsWith('diff --git ') && !/^Binary files /m.test(s))
    .map((s) => cutAtLine(dropLongLines(s.replace(/^index .*\n/m, '')).trimEnd(), DIFF_FILE_CAP))
    .join('\n');
}

async function buildDiff(
  cwd: string, trigger: Trigger, commits: Commit[], uncommitted: FileStat[], base: string, relative: string[],
): Promise<string> {
  const pending = { title: '# uncommitted', command: ['diff', base], files: uncommitted };
  const sections = commits.map((c) => ({
    title: `# commit ${c.shortHash}`, command: ['show', '--format=', c.hash], files: c.files,
  }));
  if (trigger === 'edit-burst') sections.unshift(pending);
  else sections.push(pending);

  let out = '';
  for (const s of sections.filter((s) => s.files.length > 0).slice(0, 12)) {
    const room = DIFF_CAP - out.length - s.title.length - 2;
    if (room < 200) break;
    const text = cutAtLine(await patch(cwd, s.command, s.files, relative), room);
    if (text) out += `${out ? '\n' : ''}${s.title}\n${text}`;
  }
  return out;
}

async function readReadme(dir: string): Promise<string> {
  try {
    const names = (await readdir(dir)).filter((n) => /^readme(\.(md|markdown|txt|rst))?$/i.test(n)).sort();
    const name = names.find((n) => /\.md$/i.test(n)) ?? names[0];
    // lstat: a symlinked README could point at any file on the machine.
    if (!name || !(await lstat(join(dir, name))).isFile()) return '';
    const file = await open(join(dir, name));
    try {
      const { buffer, bytesRead } = await file.read(Buffer.alloc(README_CAP * 4), 0, README_CAP * 4, 0);
      const text = buffer.toString('utf8', 0, bytesRead).replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();
      return cutAtLine(dropLongProse(text), README_CAP);
    } finally {
      await file.close();
    }
  } catch {
    return '';
  }
}

/** README paragraphs are often one long line; shorten at a word instead of dropping them. */
const dropLongProse = (text: string): string =>
  text.split('\n').map((l) => (l.length > 1000 ? l.slice(0, Math.max(0, l.lastIndexOf(' ', 1000))) : l)).join('\n');

/** For folders without git: newest files first. */
async function recentFiles(root: string): Promise<string[]> {
  const found: { path: string; mtime: number }[] = [];
  let budget = 3000;
  const walk = async (rel: string, depth: number): Promise<void> => {
    const entries = await readdir(join(root, rel), { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      if (--budget < 0) return;
      const path = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (depth < 6 && !isNoisePath(`${path}/`)) await walk(path, depth + 1);
      } else if (e.isFile() && !isNoisePath(path) && !isSensitivePath(path)) {
        const s = await lstat(join(root, path)).catch(() => null);
        if (s) found.push({ path, mtime: s.mtimeMs });
      }
    }
  };
  await walk('', 0);
  return found.sort((a, b) => b.mtime - a.mtime).slice(0, 20).map((f) => f.path);
}

function describeUncommitted(files: FileStat[], untracked: string[]): string {
  const lines = [
    ...files.map((f) => ` ${f.path} | ${f.binary ? 'binary' : `+${f.added} -${f.deleted}`}`),
    ...untracked.map((p) => ` ${p} | new file`),
  ];
  if (lines.length === 0) return '';
  const sum = (key: 'added' | 'deleted') => files.reduce((n, f) => n + f[key], 0);
  const shown = lines.slice(0, 30);
  if (lines.length > shown.length) shown.push(` ... and ${lines.length - shown.length} more`);
  return [...shown, ` ${lines.length} files changed, ${sum('added')} insertions(+), ${sum('deleted')} deletions(-)`].join('\n');
}

export async function collectContext(
  repoPath: string,
  opts: { trigger: Trigger; since?: string | null; maxCommits?: number },
): Promise<ActivityContext> {
  const root = resolve(repoPath);
  const context: ActivityContext = {
    projectName: basename(root), branch: null, trigger: opts.trigger, commits: [],
    uncommittedStat: '', changedFiles: [], diffExcerpt: '', readmeExcerpt: await readReadme(root),
  };
  if (!(await isRepo(root))) {
    context.changedFiles = await recentFiles(root);
    return context;
  }

  // When the user picked a subfolder of a bigger repo, nothing outside it is read.
  const inSubfolder = Boolean(await ask(root, ['rev-parse', '--show-prefix']));
  const relative = inSubfolder ? ['--relative'] : [];
  const scope = inSubfolder ? ['--relative', '--', '.'] : ['--'];

  const head = await headHash(root);
  const base = head ?? EMPTY_TREE;
  const [branch, commits, diff, others] = await Promise.all([
    ask(root, ['symbolic-ref', '--short', '-q', 'HEAD']),
    head ? commitsSince(root, opts.since ?? null, opts.maxCommits ?? 5, scope) : [],
    git(root, ['diff', base, '--numstat', '-z', ...DIFF_FLAGS, ...scope]),
    git(root, ['ls-files', '--others', '--exclude-standard', '-z']),
  ]);

  const uncommitted = parseNumstat(diff.stdout).filter((f) => !isPrivate(f) && !isNoisePath(f.path));
  const untracked = others.stdout.split('\0')
    // A trailing slash is a nested repo, not a file.
    .filter((p) => p && !p.endsWith('/') && !isSensitivePath(p) && !isNoisePath(p));
  const committed = commits.flatMap((c) => c.files).filter((f) => !isPrivate(f) && !isNoisePath(f.path));

  context.branch = branch || null;
  context.commits = commits.map(({ files: _files, email: _email, ...info }) => info);
  context.uncommittedStat = describeUncommitted(uncommitted, untracked);
  context.changedFiles = [
    ...new Set([...committed.map((f) => f.path), ...uncommitted.map((f) => f.path), ...untracked]),
  ].slice(0, MAX_FILES);
  context.diffExcerpt = await buildDiff(root, opts.trigger, commits, uncommitted, base, relative);
  return context;
}

/** The last HEAD moves, newest first. `id` includes the time, as HEAD can return to the same hash. */
export async function reflog(repoPath: string): Promise<{ id: string; action: string }[]> {
  const out = await ask(repoPath, ['reflog', '-50', '--date=raw', '--format=%H %gd%x1f%gs', 'HEAD', '--']);
  return (out ?? '').split('\n').filter(Boolean).map((line) => ({ id: line, action: line.split('\x1f')[1] ?? '' }));
}

/** The subset of paths that git ignores, or null when git could not tell. */
export async function ignoredPaths(repoPath: string, paths: string[]): Promise<Set<string> | null> {
  if (paths.length === 0) return new Set();
  const r = await git(repoPath, ['check-ignore', '-z', '--stdin'], paths.join('\0') + '\0');
  if (r.code !== 0 && r.code !== 1) return null; // 1 means none are ignored
  return new Set(r.stdout.split('\0').filter(Boolean));
}
