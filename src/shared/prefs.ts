import type { Hears, Language } from './types';

/** Everything the user can change in the settings window. */
export interface Prefs {
  /** How large the penguin is, and how large it is asleep compared to awake. */
  size: number;
  napSize: number;
  /** How large the bubble and its text are. */
  text: number;
  /** Less movement, whatever the system says. */
  calm: boolean;
  contrast: boolean;
  /** Whether it stays in view, asleep, between questions. */
  nap: boolean;
  voice: boolean;
  volume: number;
  language: Language;
  /** What the user answers in, out loud. */
  hears: Hears;
  often: 'more' | 'normal' | 'less';
  /** Whether it gets annoyed when a post is put off. */
  pushy: boolean;
  tellKeys: string;
  clipKeys: string;
  replay: boolean;
  clipSeconds: number;
  /** Save a clip with every question. */
  candid: boolean;
  /** Take a screenshot for the post. */
  screenshots: boolean;
  /** Added to the end of every post. */
  suffix: string;
}

export const DEFAULTS: Prefs = {
  size: 1, napSize: 0.86, text: 1, calm: false, contrast: false, nap: true, voice: true, volume: 1, language: 'hinglish', hears: 'hindi', often: 'normal', pushy: true,
  tellKeys: 'CommandOrControl+Shift+Y', clipKeys: 'CommandOrControl+Alt+R', replay: false, clipSeconds: 30, candid: true, screenshots: true,
  suffix: '@SarvamAI @SarvamForDevs #SarvamYearEndHackathon',
};

/** Slider ends. */
export const RANGE = { size: [0.7, 1.4], napSize: [0.5, 1.2], volume: [0.1, 1] } as const;
export const TEXT_SIZES = [1, 1.15, 1.3] as const;
export const CLIP_LENGTHS = [15, 30, 60] as const;

/** Between two questions, and between two suggestions to post, in minutes. */
export const PACE: Record<Prefs['often'], { question: number; nudge: number }> = {
  more: { question: 10, nudge: 60 }, normal: { question: 30, nudge: 120 }, less: { question: 120, nudge: 360 },
};

/** Electron's name for a key combination: at least one of Ctrl, Cmd and Alt, so that it can't swallow normal typing. */
const KEYS = /^(?=.*(?:CommandOrControl|Control|Command|Alt)\+)(?:(?:CommandOrControl|Control|Command|Alt|Shift)\+){1,4}(?:[A-Z0-9]|F(?:[1-9]|1[0-9]|2[0-4])|Space|Up|Down|Left|Right)$/;
export const isKeys = (v: unknown): v is string => typeof v === 'string' && KEYS.test(v);

/** Takes what makes sense and leaves the rest as it was in `base`. */
export function cleanPrefs(raw: unknown, base: Prefs = DEFAULTS): Prefs {
  const o = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const flag = (k: keyof Prefs & string) => (typeof o[k] === 'boolean' ? o[k] : base[k]) as boolean;
  const within = (k: keyof typeof RANGE) => {
    const v = o[k];
    return typeof v === 'number' && Number.isFinite(v) ? Math.min(RANGE[k][1], Math.max(RANGE[k][0], v)) : base[k];
  };
  const one = <T>(k: keyof Prefs, all: readonly T[]) => (all.includes(o[k] as T) ? o[k] : base[k]) as T;
  return {
    size: within('size'), napSize: within('napSize'), volume: within('volume'), text: one('text', TEXT_SIZES as readonly number[]),
    calm: flag('calm'), contrast: flag('contrast'), nap: flag('nap'), voice: flag('voice'), pushy: flag('pushy'), replay: flag('replay'), candid: flag('candid'), screenshots: flag('screenshots'),
    language: one('language', ['hinglish', 'english'] as const), hears: one('hears', ['hindi', 'tamil', 'marathi'] as const), often: one('often', ['more', 'normal', 'less'] as const), clipSeconds: one('clipSeconds', CLIP_LENGTHS as readonly number[]),
    tellKeys: isKeys(o.tellKeys) ? o.tellKeys : base.tellKeys, clipKeys: isKeys(o.clipKeys) ? o.clipKeys : base.clipKeys,
    suffix: typeof o.suffix === 'string' && o.suffix.length <= 150 ? o.suffix : base.suffix,
  };
}

/** How the combination is written on this kind of keyboard. */
export function keysLabel(keys: string, mac: boolean): string {
  const names: Record<string, string> = mac
    ? { CommandOrControl: 'Cmd', Command: 'Cmd', Control: 'Ctrl', Alt: 'Option' }
    : { CommandOrControl: 'Ctrl', Control: 'Ctrl', Command: 'Win' };
  return keys.split('+').map((k) => names[k] ?? k).join('+');
}

/** The combination that is being pressed, or null while it isn't one yet. */
export function keysFrom(e: Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>, mac: boolean): string | null {
  const key = /^Key([A-Z])$/.exec(e.code)?.[1] ?? /^Digit(\d)$/.exec(e.code)?.[1] ?? /^Arrow(Up|Down|Left|Right)$/.exec(e.code)?.[1] ?? (/^(F\d+|Space)$/.test(e.code) ? e.code : null);
  if (!key) return null;
  const mods = [(mac ? e.metaKey : e.ctrlKey) && 'CommandOrControl', mac && e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean);
  const keys = [...mods, key].join('+');
  return isKeys(keys) ? keys : null;
}
