import type { UiAction } from '../shared/ipc';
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
    case 'not-now':
    case 'pick-folder':
    case 'retry':
    case 'close':
      return { type: a.type };
    default:
      return null;
  }
}
