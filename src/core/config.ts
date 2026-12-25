import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const NAME = 'SARVAM_API_KEY';

/** The environment wins; otherwise the first `.env` in `dirs` that has a non-empty key. */
export function loadApiKey(dirs: string[]): string | null {
  const fromEnv = process.env[NAME]?.trim();
  if (fromEnv) return fromEnv;
  for (const dir of dirs) {
    let text: string;
    try {
      text = readFileSync(join(dir, '.env'), 'utf8');
    } catch {
      continue;
    }
    const raw = new RegExp(`^\\uFEFF?[ \\t]*(?:export[ \\t]+)?${NAME}[ \\t]*=[ \\t]*(.*)$`, 'm').exec(text)?.[1]?.trim() ?? '';
    const value = /^(["'])(.*?)\1/.exec(raw)?.[2] ?? raw.replace(/(^|\s)#.*$/, '');
    if (value.trim()) return value.trim();
  }
  return null;
}
