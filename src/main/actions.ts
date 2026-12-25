import type { UiAction } from '../shared/ipc';
import type { Platform } from '../shared/types';

const MAX_TEXT = 10_000;
/** 30 seconds of 16 kHz mono sound, with room to spare. */
const MAX_AUDIO = 1_500_000;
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
    case 'answer':
      return typeof a.text === 'string' && a.text.trim() && a.text.length <= MAX_TEXT ? { type: 'answer', text: a.text.trim() } : null;
    case 'answer-audio':
      return a.bytes instanceof Uint8Array && a.bytes.length > 0 && a.bytes.length <= MAX_AUDIO && a.mimeType === 'audio/wav'
        ? { type: 'answer-audio', bytes: a.bytes, mimeType: a.mimeType } : null;
    case 'forget':
      return typeof a.id === 'string' && a.id.length <= 100 ? { type: 'forget', id: a.id } : null;
    case 'save-key':
      return typeof a.key === 'string' && a.key.length <= 500 ? { type: 'save-key', key: a.key.trim() } : null;
    case 'copy':
      return a.what === 'text' || a.what === 'picture' ? { type: 'copy', what: a.what } : null;
    case 'picture-pick':
      return typeof a.id === 'string' && a.id.length <= 200 ? { type: 'picture-pick', id: a.id } : null;
    case 'clip-show':
    case 'clip-drag':
      return typeof a.file === 'string' && a.file && a.file.length <= 4096 ? { type: a.type, file: a.file } : null;
    case 'drop-folder':
      return typeof a.path === 'string' && a.path && a.path.length <= 4096 ? { type: 'drop-folder', path: a.path } : null;
    case 'replay-pause':
    case 'replay-on':
    case 'open-privacy':
    case 'clip-remove':
    case 'make-short':
    case 'tour-start':
    case 'tour-end':
    case 'sample-mode':
    case 'get-key':
    case 'open-settings':
    case 'hear-again':
    case 'typing':
    case 'write-post':
    case 'open-diary':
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
export const parseDrag = (raw: unknown): number | null => (num(raw) ? raw : null);
