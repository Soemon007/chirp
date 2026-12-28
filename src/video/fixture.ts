import { copyFile, lstat, mkdir, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { assetId } from './library';
import type { Preset } from './types';

export interface FixtureDraft { planId: string; draftId: string }
export interface VideoFixture {
  version: 1;
  projectId: string;
  drafts: Record<Preset, FixtureDraft>;
}

export const fixtureDatabase = 'project-memory.sqlite';

function uuid(value: unknown): value is string {
  return typeof value === 'string' && assetId.test(value);
}

export function parseFixture(input: unknown): VideoFixture {
  if (!input || typeof input !== 'object') throw new Error('The video fixture manifest is missing.');
  const value = input as Partial<VideoFixture>;
  const full = value.drafts?.full_project, update = value.drafts?.build_update;
  if (value.version !== 1 || !uuid(value.projectId) || !uuid(full?.planId) || !uuid(full?.draftId) ||
    !uuid(update?.planId) || !uuid(update?.draftId)) {
    throw new Error('This video fixture has an invalid project or draft reference.');
  }
  return { version: 1, projectId: value.projectId, drafts: {
    full_project: { planId: full.planId, draftId: full.draftId }, build_update: { planId: update.planId, draftId: update.draftId },
  } };
}

/** Only the database and managed media go into the disposable demo profile. */
export async function copyVideoFixture(source: string, profile: string): Promise<VideoFixture> {
  const fixture = parseFixture(JSON.parse(await readFile(join(source, 'fixture.json'), 'utf8')));
  const mediaPath = join('video-media', fixture.projectId);
  const sourceMedia = join(source, mediaPath);
  if (!(await lstat(sourceMedia)).isDirectory() || !(await lstat(join(source, fixtureDatabase))).isFile()) {
    throw new Error('The video fixture is missing its database or media directory.');
  }
  const entries = await readdir(sourceMedia, { withFileTypes: true });
  const files = entries.filter((entry) => entry.isFile() && /^([a-f\d-]{36})\.(media|jpg)$/.test(entry.name));
  await mkdir(join(profile, mediaPath), { recursive: true });
  await copyFile(join(source, fixtureDatabase), join(profile, fixtureDatabase));
  await Promise.all(files.map((entry) => copyFile(join(sourceMedia, entry.name), join(profile, mediaPath, entry.name))));
  return fixture;
}
