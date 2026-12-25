import type { ActivityContext } from '../shared/types';

// Matches what core/prompts.ts puts in the draft request.
const MAX_COMMITS = 20;
const MAX_FILES = 40;

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** One plain sentence on what left the machine. `ctx` must be the redacted context. */
export function sentSummary(ctx: ActivityContext, mock = false, answers = 0): string {
  const parts: string[] = [];
  if (answers) parts.push(`${count(answers, 'diary answer')}`);
  if (ctx.commits.length) parts.push(count(Math.min(ctx.commits.length, MAX_COMMITS), 'commit message'));
  if (ctx.changedFiles.length) parts.push(count(Math.min(ctx.changedFiles.length, MAX_FILES), 'file name'));
  const bytes = Buffer.byteLength(ctx.diffExcerpt);
  if (bytes) parts.push(bytes < 1024 ? 'a diff excerpt under 1 KB' : `a ${Math.round(bytes / 1024)} KB diff excerpt`);
  if (ctx.readmeExcerpt) parts.push('the README intro');
  parts.push('the project name');
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0];
  const never = '.env and ignored files are never read.';
  return mock
    ? `Sample mode: nothing was sent. With a key, Sarvam would get ${list}. ${never}`
    : `Sent to Sarvam: ${list}. ${never}`;
}
