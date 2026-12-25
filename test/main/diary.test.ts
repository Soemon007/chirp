import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, it } from 'vitest';
import { Diary } from '../../src/main/diary';
import { TestRepo } from '../watch/helpers';

const entry = { kind: 'logged', evidence: '', question: 'Kya hua?', answer: 'Bas', commit: null } as const;

it('survives a restart, privately and outside the project', () => {
  const data = new TestRepo(false).path;
  const file = Diary.fileFor(data, '/some/project');
  expect(file.startsWith(data)).toBe(true);
  new Diary(file).add(entry);
  const again = new Diary(file);
  expect(again.all()).toMatchObject([{ ...entry, postedAt: null }]);
  if (process.platform !== 'win32') expect(statSync(file).mode & 0o077).toBe(0);
  again.posted([again.all()[0]!.id]);
  expect(new Diary(file).waiting()).toEqual([]);
  expect(Diary.fileFor(data, '/other')).not.toBe(file);
});

it('puts a damaged file aside instead of overwriting it', () => {
  const file = Diary.fileFor(new TestRepo(false).path, 'p');
  new Diary(file).add(entry);
  writeFileSync(file, '[{"answer": "half');
  const d = new Diary(file);
  expect(d.all()).toEqual([]);
  d.add(entry);
  const aside = readdirSync(dirname(file)).find((n) => n.includes('damaged'))!;
  expect(readFileSync(join(dirname(file), aside), 'utf8')).toContain('half');
  expect(existsSync(file)).toBe(true);
});
