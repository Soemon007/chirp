import { mkdir, stat, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import type { Footage } from '../shared/studio';
import type { Clip } from '../shared/types';

const pad = (n: number) => String(n).padStart(2, '0');
const tidy = (name: string) => name.replaceAll(/[^\p{L}\p{N} ._-]+/gu, ' ').replaceAll(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 60);

/** The folder with the videos, one subfolder per project. In the user's own Movies or Videos folder, so they are easy to find and to throw away. */
export class Reel {
  constructor(readonly root: string) {}

  folder(project: string): string { return join(this.root, tidy(project) || 'project'); }

  async keep(footage: Footage, project: string, about: string, at = new Date()): Promise<Clip> {
    const dir = this.folder(project);
    await mkdir(dir, { recursive: true });
    const when = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}.${pad(at.getMinutes())}.${pad(at.getSeconds())}`;
    const base = [when, tidy(about)].filter(Boolean).join(' ');
    for (let n = 1; ; n++) {
      const file = join(dir, `${base}${n > 1 ? ` (${n})` : ''}.mp4`);
      try {
        await writeFile(file, footage.bytes, { flag: 'wx', mode: 0o600 });
        return { file, poster: footage.poster, seconds: footage.seconds };
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST' || n > 50) throw e;
      }
    }
  }

  /** The page only ever names a video, and it has to be one of these. */
  owns(file: string): boolean {
    const inside = relative(resolve(this.root), resolve(file));
    return !!inside && !inside.startsWith('..') && !isAbsolute(inside) && file.endsWith('.mp4');
  }

  async exists(clip: Clip | null): Promise<boolean> {
    return !!clip && this.owns(clip.file) && (await stat(clip.file).then((s) => s.isFile(), () => false));
  }
}

/** A player asks for a video in pieces. Null when the piece makes no sense. */
export function piece(range: string | null, size: number): { from: number; to: number } | null {
  if (!range) return { from: 0, to: size - 1 };
  const m = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!m || (!m[1] && !m[2])) return null;
  const from = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const to = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return from <= to && from < size ? { from, to } : null;
}
