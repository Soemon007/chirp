import type { GlassRect, UiAction } from '../shared/ipc';
import type { Platform } from '../shared/types';

const MAX_TEXT = 10_000;
const isPlatform = (v: unknown): v is Platform => v === 'x' || v === 'linkedin';

/** Rebuilds the action from known fields, so nothing unexpected crosses from the renderer. */
export function parseAction(raw: unknown): UiAction | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const a = raw as Record<string, unknown>;
  switch (a.type) {
    case 'choose':
      return isPlatform(a.platform) ? { type: 'choose', platform: a.platform } : null;
    case 'open':
      return isPlatform(a.platform) && typeof a.text === 'string' && a.text.trim() && a.text.length <= MAX_TEXT
        ? { type: 'open', platform: a.platform, text: a.text } : null;
    case 'save-key':
      return typeof a.key === 'string' && a.key.length <= 500 ? { type: 'save-key', key: a.key.trim() } : null;
    case 'copy':
      return a.what === 'text' || a.what === 'picture' ? { type: 'copy', what: a.what } : null;
    case 'picture-pick':
      return typeof a.id === 'string' && a.id.length <= 200 ? { type: 'picture-pick', id: a.id } : null;
    case 'drop-folder':
      return typeof a.path === 'string' && a.path && a.path.length <= 4096 ? { type: 'drop-folder', path: a.path } : null;
    case 'sample-folder':
    case 'wake':
    case 'picture-list':
    case 'picture-cancel':
    case 'picture-remove':
    case 'not-now':
    case 'pick-folder':
    case 'retry':
    case 'close':
      return { type: a.type };
    default:
      return null;
  }
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 20_000;

export function parseRect(raw: unknown): GlassRect | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { x, y, width, height, opacity } = raw as Record<string, unknown>;
  return num(x) && num(y) && num(width) && num(height) && num(opacity) ? { x, y, width, height, opacity } : null;
}
export const parseDrag = (raw: unknown): number | null => (num(raw) ? raw : null);
