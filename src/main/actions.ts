import { DEMO_STAGES } from '../shared/demo';
import type { GlassRect, UiAction } from '../shared/ipc';
import type { Platform } from '../shared/types';
import { categories, tones, type PostRequest } from '../posts/types';

const MAX_TEXT = 10_000;
/** 30 seconds of 16 kHz mono sound, with room to spare. */
const MAX_AUDIO = 1_500_000;
const isPlatform = (v: unknown): v is Platform => v === 'x' || v === 'linkedin';
const language = (v: unknown) => v === 'english' || v === 'hinglish' ? v : undefined;

function postRequest(raw: unknown): PostRequest | null {
  if (!raw || typeof raw !== 'object') return null;
  const a = raw as Record<string, unknown>;
  const lang = language(a.language);
  const tone = tones.find((value) => value === a.tone);
  const category = Object.keys(categories).find((key) => key === a.category) as PostRequest['category'] | undefined;
  if (!category || !tone || !lang || !isPlatform(a.platform)) return null;
  const result: PostRequest = { category, platform: a.platform, language: lang, tone };
  for (const key of ['aspectId', 'eventId', 'from', 'to', 'link', 'context'] as const) {
    const v = a[key];
    if (v === undefined || v === '') continue;
    if (typeof v !== 'string' || v.length > (key === 'context' ? 4000 : key === 'link' ? 500 : 100)) return null;
    if ((key === 'from' || key === 'to') && (!/^\d{4}-\d{2}-\d{2}$/.test(v) || !Number.isFinite(Date.parse(v)))) return null;
    result[key] = v;
  }
  return result;
}

/** Rebuilds the action from known fields, so nothing unexpected crosses from the renderer. */
export function parseAction(raw: unknown): UiAction | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const a = raw as Record<string, unknown>;
  switch (a.type) {
    case 'choose':
      return isPlatform(a.platform) ? { type: 'choose', platform: a.platform } : null;
    case 'open':
      return isPlatform(a.platform) && typeof a.text === 'string' && a.text.trim() && a.text.length <= MAX_TEXT
        ? { type: 'open', platform: a.platform, text: a.text, ...(language(a.language) && { language: language(a.language) }) } : null;
    case 'post-generate': {
      const request = postRequest(a.request);
      return request ? { type: 'post-generate', request, skip: a.skip === true } : null;
    }
    case 'post-variant': {
      const lang = language(a.language);
      return lang && isPlatform(a.platform) ? { type: 'post-variant', platform: a.platform, language: lang, regenerate: a.regenerate === true } : null;
    }
    case 'post-quick':
      return { type: 'post-quick', ...(isPlatform(a.platform) && { platform: a.platform }) };
    case 'post-resume':
      return typeof a.id === 'string' && /^[a-f0-9-]{36}$/.test(a.id) ? { type: 'post-resume', id: a.id } : null;
    case 'post-save':
    case 'post-video':
      return typeof a.text === 'string' && a.text.trim() && a.text.length <= MAX_TEXT ? { type: a.type, text: a.text } : null;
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
    case 'demo':
      return { type: 'demo', ...(language(a.language) && { language: language(a.language) }) };
    case 'demo-stage': {
      const id = DEMO_STAGES.find((stage) => stage === a.id);
      return id ? { type: 'demo-stage', id } : null;
    }
    case 'demo-play':
    case 'demo-end':
    case 'answer-sample':
      return { type: a.type };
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
    case 'mute':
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
export function parseRect(raw: unknown): GlassRect | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { x, y, width, height, opacity } = raw as Record<string, unknown>;
  return num(x) && num(y) && num(width) && num(height) && num(opacity) ? { x, y, width, height, opacity } : null;
}
export const parseDrag = (raw: unknown): number | null => (num(raw) ? raw : null);
