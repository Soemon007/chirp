import { realpath } from 'node:fs/promises';
import { relative, sep } from 'node:path';
import { isSensitivePath, redactSecrets } from '../core/redact';
import { git, isNoisePath } from '../watch/git';
import type { Evidence, GitCommit, GitSnapshot, ProjectLocation } from './types';

const hash = /^[0-9a-f]{40}$|^[0-9a-f]{64}$/;
const unique = <T>(values: T[]) => [...new Set(values)];
const safePath = (path: string) => !!path && !isSensitivePath(path) && !isNoisePath(path) && redactSecrets(path) === path;
const literal = (path: string) => ':(top,literal)' + path;
const scoped = (scope: string) => scope ? ['--', literal(scope)] : ['--'];
const inScope = (project: ProjectLocation, path: string) => !project.scope || path.startsWith(project.scope + '/');

const read = (cwd: string, args: string[], input?: string) => git(cwd, ['--no-replace-objects', ...args], input, true);

function complete(result: Awaited<ReturnType<typeof read>>, label: string) {
  if (result.code !== 0 || result.truncated) throw new Error('Git ' + label + ' could not be read completely');
  return result.stdout;
}

function hashes(text: string) {
  const rows = text.trim().split(/\r?\n/).filter(Boolean);
  if (!rows.every((row) => hash.test(row))) throw new Error('Git returned an invalid object ID');
  return unique(rows);
}

export async function locate(folder: string): Promise<ProjectLocation> {
  const path = await realpath(folder);
  const top = complete(await read(path, ['rev-parse', '--show-toplevel']), 'worktree').replace(/\r?\n$/, '');
  const root = await realpath(top);
  const scope = relative(root, path).split(sep).join('/');
  if (scope === '..' || scope.startsWith('../')) throw new Error('The selected folder is outside the worktree');
  return { root, scope };
}

export async function snapshot(project: ProjectLocation): Promise<GitSnapshot> {
  const [headResult, tipsResult, logResult] = await Promise.all([
    read(project.root, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}']),
    read(project.root, ['for-each-ref', '--format=%(objectname)', 'refs/heads']),
    read(project.root, ['reflog', 'show', '-n', '100', '--format=%H', 'HEAD']),
  ]);
  const head = headResult.code === 1 ? null : hashes(complete(headResult, 'HEAD'))[0] ?? null;
  if (!head && headResult.code === 1) {
    const symbolic = await read(project.root, ['symbolic-ref', '--quiet', 'HEAD']);
    if (symbolic.code !== 0) throw new Error('Git HEAD is unavailable');
  }
  const tips = hashes(complete(tipsResult, 'branch tips'));
  const recent = logResult.code === 0 ? hashes(complete(logResult, 'reflog')) : [];
  return { head, tips: unique([...tips, ...(head ? [head] : [])]).sort(), recent };
}

export const frontier = (state: GitSnapshot) => unique([...state.tips, ...state.recent]);

export async function newCommits(project: ProjectLocation, current: string[], excluded: string[]) {
  if (!current.length || current.every((id) => excluded.includes(id))) return [];
  const input = [...current, ...unique(excluded).map((id) => '^' + id)].join('\n') + '\n';
  return hashes(complete(await read(project.root, ['rev-list', '--stdin', '--topo-order', '--reverse'], input), 'commit range'));
}

export async function availableRoots(project: ProjectLocation, roots: string[]) {
  if (!roots.length) return roots;
  const input = unique(roots).join('\n') + '\n';
  const output = complete(await read(project.root, ['cat-file', '--batch-check=%(objectname) %(objecttype)'], input), 'checkpoint objects');
  return hashes(output.split(/\r?\n/).flatMap((line) => line.endsWith(' commit') ? [line.slice(0, -7)] : []).join('\n'));
}

function excerpt(text: string, limit: number, truncated = false) {
  if (truncated) text = text.slice(0, text.lastIndexOf('\n') + 1);
  const safe = redactSecrets(text);
  return safe.length <= limit ? safe : safe.slice(0, Math.max(0, safe.lastIndexOf('\n', limit)));
}

export async function seedContext(project: ProjectLocation, id: string | null) {
  if (!id) return { paths: [], excerpts: [], partial: false };
  const result = await read(project.root, ['ls-tree', '-r', '-z', '--name-only', id, ...scoped(project.scope)]);
  if (result.code !== 0) complete(result, 'tree');
  const paths = result.stdout.split('\0').slice(0, -1).filter((path) => inScope(project, path) && safePath(path));
  const important = paths.filter((path) => /(?:^|\/)(readme[^/]*|package\.json|pyproject\.toml|cargo\.toml|go\.mod)$/i.test(path));
  const excerpts = await Promise.all(important.slice(0, 8).map(async (path) => {
    const blob = await read(project.root, ['show', id + ':' + path]);
    // Leave at least one line out of small files, too. The path alone is enough for one-line manifests.
    const lines = blob.stdout.trimEnd().split('\n');
    const prefix = lines.slice(0, Math.min(24, Math.max(0, lines.length - 1))).join('\n');
    return { path, text: blob.code === 0 ? excerpt(prefix, 1200) : '' };
  }));
  const sample = unique([...important, ...paths.filter((path) => !path.includes('/')), ...paths]);
  return { paths: sample.slice(0, 350), excerpts, partial: !!result.truncated || sample.length > 350 };
}

export interface FileChange { path: string; previous?: string; status: string }

function parseChanges(raw: string): FileChange[] {
  const cells = raw.split('\0');
  const files: FileChange[] = [];
  for (let i = 0; i < cells.length - 1;) {
    const status = cells[i++]!;
    const first = cells[i++]!;
    if (/^[RC]/.test(status)) files.push({ status, previous: first, path: cells[i++]! });
    else files.push({ status, path: first });
  }
  return files;
}

function isArtifact(path: string) {
  return /(?:^|[/_.-])(bench(?:mark)?s?|results?|eval(?:uation)?s?|metrics?|reports?)(?:[/_.-]|$)/i.test(path);
}

export async function readCommit(project: ProjectLocation, id: string) {
  if (!hash.test(id)) throw new Error('Invalid commit ID');
  const [actual, parents, authoredAt, committedAt, subject, body] = complete(
    await read(project.root, ['show', '-s', '--format=%H%x00%P%x00%aI%x00%cI%x00%s%x00%b', id]), 'commit metadata',
  ).split('\0');
  if (actual !== id || !authoredAt || !committedAt) throw new Error('Git commit metadata is incomplete');
  const parentIds = (parents ?? '').split(' ').filter(Boolean);
  if (!parentIds.every((parent) => hash.test(parent))) throw new Error('Git returned an invalid parent ID');
  const commit: GitCommit = {
    hash: id, parents: parentIds, authoredAt: new Date(authoredAt).toISOString(), committedAt: new Date(committedAt).toISOString(),
    subject: excerpt((subject ?? '') + '\n', 1200).trim(), body: excerpt(body ?? '', 3500).trim(),
  };
  const range = parentIds.length ? [parentIds[0]!, id] : ['--root', id];
  const flags = ['diff-tree', '-r', '--no-commit-id', '--no-ext-diff', '--no-textconv', '--find-renames', '--ignore-submodules=all'];
  const changes = parseChanges(complete(await read(project.root, [...flags, '--name-status', '-z', ...range, ...scoped(project.scope)]), 'changed paths'))
    .filter((change) => inScope(project, change.path) && safePath(change.path) &&
      (!change.previous || (safePath(change.previous) && inScope(project, change.previous))));
  const evidence: Evidence[] = [{ id: 'commit', source: 'commit', ref: id, excerpt: [commit.subject, commit.body].filter(Boolean).join('\n') }];
  const ranked = [...changes].sort((a, b) => Number(isArtifact(b.path)) - Number(isArtifact(a.path)));
  let partial = changes.length > 12;
  for (const change of ranked.slice(0, 12)) {
    const paths = unique([change.path, ...(change.previous ? [change.previous] : [])]).map(literal);
    const result = await read(project.root, [...flags, '-p', '--no-color', '--unified=3', ...range, '--', ...paths]);
    if (result.code !== 0) throw new Error('Git could not read a changed file');
    const diff = excerpt(result.stdout, 1800, !!result.truncated);
    partial ||= !!result.truncated || result.stdout.length > 1800;
    if (diff) evidence.push({ id: 'file-' + evidence.length, source: isArtifact(change.path) ? 'artifact' : 'diff', ref: change.path, excerpt: diff });
  }
  return { commit, changes, evidence, partial };
}
