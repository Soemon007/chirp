import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseAction } from '../../src/main/actions';
import { Controller, type Nudge, type Question, type Picture } from '../../src/main/controller';
import { Diary } from '../../src/main/diary';
import { MemoryStore } from '../../src/memory/store';
import { PostService } from '../../src/posts/service';
import type { UiState } from '../../src/shared/ipc';
import type { ActivityContext, DiaryEntry, Drafts, Recording } from '../../src/shared/types';

const commit = (shortHash: string) => ({ hash: shortHash + '0', shortHash, subject: 'Fix', body: '', date: '', filesChanged: 1, insertions: 1, deletions: 0 });
const ctx: ActivityContext = {
  projectName: 'demo', branch: 'main', trigger: 'commit', commits: [commit('aaa'), commit('bbb')],
  uncommittedStat: '', changedFiles: ['a.ts'], diffExcerpt: 'x'.repeat(2048), readmeExcerpt: 'Demo',
};
const nudge: Nudge = { ctx, line: 'Nice.', speech: null, level: 0 };
const drafts: Drafts = { posts: { hinglish: { x: 'chhota', linkedin: 'lamba' }, english: { x: 'short', linkedin: 'long' } }, sourceCommits: ['bbb'] };
const CLIP = { file: '/clips/a.mp4', poster: 'p', seconds: 30 };
const SHORT = { file: '/clips/short.mp4', poster: 's', seconds: 28 };
const tick = () => vi.advanceTimersByTimeAsync(0);

function make(posts?: () => PostService | null) {
  const calls: { resolve(d: Drafts): void; reject(e: Error): void }[] = [];
  const log: string[] = [];
  const states: UiState[] = [];
  const diary = new Diary();
  const transcribe = vi.fn(async (_r: Recording, _names: string[], _hears?: string) => 'timezone galat tha');
  const given: DiaryEntry[][] = [];
  const deps = {
    posts,
    push: (s: UiState) => { states.push(s); },
    brain: () => ({
      isMock: false,
      decide: vi.fn(), line: vi.fn(), speak: vi.fn(), ask: vi.fn(), transcribe,
      draft: (_c: ActivityContext, d: DiaryEntry[] = []) => (given.push(d), new Promise<Drafts>((resolve, reject) => calls.push({ resolve, reject }))),
    }),
    redact: (c: ActivityContext) => c,
    friendly: () => 'Sarvam is busy.',
    isKeyProblem: (e: unknown) => (e as Error).message === '401',
    copy: async (t: string) => { log.push(`copy ${t}`); },
    copyPicture: vi.fn(async (p: Picture) => { log.push(`copy picture ${p.preview}`); }),
    listWindows: vi.fn(async () => [{ id: 'w1', name: 'Editor', preview: 'p' }]),
    takeWindow: vi.fn(async (): Promise<Picture | null> => ({ preview: 'window' })),
    language: () => 'hinglish' as const,
    posted: vi.fn(),
    openExternal: vi.fn(async (u: string) => { log.push(`open ${u}`); }),
    forceNudge: vi.fn(async () => {}),
    diary: () => diary,
    recentWork: vi.fn(async () => ctx),
    postPicture: () => null,
    hears: () => 'tamil' as const,
    names: () => ['demo'],
    setup: () => ({ hasKey: true, folder: 'f' }),
    binClip: vi.fn(),
    film: vi.fn(async (_p: (part: number) => void) => ({ clip: SHORT, moments: 2 })),
  };
  return { c: new Controller(deps), calls, log, states, deps, diary, transcribe, given };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('Controller', () => {
  it('offers the chosen platform’s Quick draft explicitly when project memory is off', async () => {
    const store = new MemoryStore(':memory:');
    try {
      const project = store.project({ root: '/fixture', scope: '' });
      const chat = vi.fn(async () => '');
      const { c, calls } = make(() => new PostService(store, project, { chat }, ''));
      await c.writePost();
      expect(c.state).toMatchObject({ view: 'post-scope', options: { available: false } });
      expect(calls).toHaveLength(0);
      c.handle({ type: 'post-quick', platform: 'linkedin' });
      await tick();
      expect(calls).toHaveLength(1);
      calls[0]!.resolve(drafts);
      await tick();
      expect(c.state).toMatchObject({ view: 'draft', platform: 'linkedin' });
      expect(chat).not.toHaveBeenCalled();
    } finally { store.close(); }
  });
  it('goes from nudge to draft to opened, copying before opening, then hides', async () => {
    const { c, calls, log } = make();
    c.onNudge(nudge);
    c.handle({ type: 'choose', platform: 'x' });
    expect(c.state).toMatchObject({ view: 'drafting', platform: 'x' });
    calls[0]!.resolve(drafts);
    await tick();
    expect(c.state).toMatchObject({ view: 'draft', platform: 'x', commits: [{ shortHash: 'bbb' }] });
    expect(c.state).toHaveProperty('sentSummary', 'Sent to Sarvam: 2 commit messages, 1 file name, a 2 KB diff excerpt, the README intro and the project name. .env and ignored files are never read.');
    c.handle({ type: 'open', platform: 'x', text: 'edited' });
    await tick();
    expect(log).toEqual(['copy edited', 'open https://x.com/intent/tweet?text=edited']);
    expect(c.state).toEqual({ view: 'opened', platform: 'x', hasPicture: false, clipboard: 'text', clip: null });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(c.state.view).toBe('hidden');
  });

  it('ignores a draft that arrives after the user dismissed it', async () => {
    const { c, calls } = make();
    c.onNudge(nudge);
    c.handle({ type: 'choose', platform: 'x' });
    c.handle({ type: 'close' });
    calls[0]!.resolve(drafts);
    await tick();
    expect(c.state.view).toBe('hidden');
  });

  it('ignores a late draft from an earlier nudge', async () => {
    const { c, calls } = make();
    c.onNudge(nudge);
    c.handle({ type: 'choose', platform: 'x' });
    c.handle({ type: 'close' });
    c.onNudge({ ...nudge, line: 'Second' });
    calls[0]!.resolve(drafts);
    await tick();
    expect(c.state).toMatchObject({ view: 'nudge', line: 'Second' });
    c.handle({ type: 'choose', platform: 'linkedin' });
    expect(calls).toHaveLength(2);
  });

  it('does not replace a draft with a new nudge', async () => {
    const { c, calls } = make();
    c.onNudge(nudge);
    c.handle({ type: 'choose', platform: 'x' });
    expect(c.onNudge(nudge)).toBe(false);
    calls[0]!.resolve(drafts);
    await tick();
    expect(c.onNudge(nudge)).toBe(false);
    expect(c.state.view).toBe('draft');
  });

  it('shows the friendly message and retries', async () => {
    const { c, calls } = make();
    c.onNudge(nudge);
    c.handle({ type: 'choose', platform: 'linkedin' });
    calls[0]!.reject(new Error('503'));
    await tick();
    expect(c.state).toEqual({ view: 'error', message: 'Sarvam is busy.', canRetry: true });
    c.handle({ type: 'retry' });
    calls[1]!.resolve(drafts);
    await tick();
    expect(c.state).toMatchObject({ view: 'draft', platform: 'linkedin' });
  });

  it('offers the other platform afterwards without drafting again', async () => {
    const { c, calls } = make();
    c.onNudge(nudge);
    c.handle({ type: 'choose', platform: 'x' });
    calls[0]!.resolve(drafts);
    await tick();
    c.handle({ type: 'open', platform: 'x', text: 'a' });
    await tick();
    c.handle({ type: 'choose', platform: 'linkedin' });
    expect(c.state).toMatchObject({ view: 'draft', platform: 'linkedin' });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(c.state.view).toBe('draft');
    expect(calls).toHaveLength(1);
  });

  it('asks for a paste when the post is too long for a link', async () => {
    const { c, calls, log } = make();
    c.onNudge(nudge);
    c.handle({ type: 'choose', platform: 'linkedin' });
    calls[0]!.resolve(drafts);
    await tick();
    const text = 'word '.repeat(500);
    c.handle({ type: 'open', platform: 'linkedin', text });
    await tick();
    expect(log).toEqual([`copy ${text}`, 'open https://www.linkedin.com/feed/?shareActive=true']);
    expect(c.state).toEqual({ view: 'opened', platform: 'linkedin', pasteNeeded: true, hasPicture: false, clipboard: 'text', clip: null });
  });

  async function withPicture(platform: 'x' | 'linkedin') {
    const t = make();
    t.c.onNudge(nudge, { preview: 'screen' });
    t.c.handle({ type: 'choose', platform });
    t.calls[0]!.resolve(drafts);
    await tick();
    return t;
  }

  it('hands over the screenshot on X, where the link already carries the text', async () => {
    const { c, log, deps } = await withPicture('x');
    c.handle({ type: 'open', platform: 'x', text: 'hi' });
    await tick();
    expect(log).toEqual(['copy hi', 'open https://x.com/intent/tweet?text=hi', 'copy picture screen']);
    expect(c.state).toMatchObject({ view: 'opened', clipboard: 'picture', hasPicture: true });
    expect(deps.posted).toHaveBeenCalledTimes(1);
    c.handle({ type: 'copy', what: 'text' });
    await tick();
    expect(log.at(-1)).toBe('copy hi');
    expect(c.state).toMatchObject({ clipboard: 'text' });
  });

  it('never replaces the LinkedIn text until asked', async () => {
    const { c, log } = await withPicture('linkedin');
    c.handle({ type: 'open', platform: 'linkedin', text: 'hi' });
    await tick();
    expect(log.filter((l) => l.startsWith('copy'))).toEqual(['copy hi']);
    expect(c.state).toMatchObject({ clipboard: 'text', hasPicture: true });
    c.handle({ type: 'copy', what: 'picture' });
    await tick();
    expect(log.at(-1)).toBe('copy picture screen');
    expect(c.state).toMatchObject({ clipboard: 'picture' });
  });

  it('says text when the screenshot could not be copied', async () => {
    const { c, deps } = await withPicture('x');
    deps.copyPicture.mockRejectedValueOnce(new Error('busy'));
    c.handle({ type: 'open', platform: 'x', text: 'hi' });
    await tick();
    expect(c.state).toMatchObject({ view: 'opened', clipboard: 'text' });
  });

  it('swaps the screenshot for a window, or removes it', async () => {
    const { c } = await withPicture('x');
    c.handle({ type: 'picture-list' });
    await tick();
    expect(c.state).toMatchObject({ view: 'draft', choices: [{ id: 'w1' }], picture: { preview: 'screen' } });
    c.handle({ type: 'picture-pick', id: 'w1' });
    await tick();
    expect(c.state).toMatchObject({ choices: null, picture: { preview: 'window' } });
    c.handle({ type: 'picture-remove' });
    expect(c.state).toMatchObject({ picture: null });
  });

  it('does not reopen a draft that was closed while windows were being listed', async () => {
    const { c } = await withPicture('x');
    c.handle({ type: 'picture-list' });
    c.handle({ type: 'close' });
    await tick();
    expect(c.state.view).toBe('hidden');
  });

  it('goes to setup when the key is refused', async () => {
    const { c, calls } = make();
    c.onNudge(nudge);
    c.handle({ type: 'choose', platform: 'x' });
    calls[0]!.reject(new Error('401'));
    await tick();
    expect(c.state).toMatchObject({ view: 'setup', error: 'Sarvam is busy.' });
  });

  it('shows a forced nudge that failed', async () => {
    const { c, deps } = make();
    deps.forceNudge.mockRejectedValueOnce(new Error('offline'));
    await c.force();
    expect(c.state.view).toBe('error');
  });
});

describe('parseAction', () => {
  it('keeps only known fields', () => {
    expect(parseAction({ type: 'choose', platform: 'x', extra: 1 })).toEqual({ type: 'choose', platform: 'x' });
    expect(parseAction({ type: 'save-key', key: ' k ' })).toEqual({ type: 'save-key', key: 'k' });
    expect(parseAction({ type: 'mute', voice: 1 })).toEqual({ type: 'mute' });
  });
  it.each([null, 'close', {}, { type: 'quit' }, { type: 'choose', platform: 'mastodon' }, { type: 'open', platform: 'x' },
    { type: 'open', platform: 'x', text: '  ' }, { type: 'open', platform: 'x', text: 'a'.repeat(10_001) }, { type: 'save-key', key: 3 }])('rejects %j', (raw) => {
    expect(parseAction(raw)).toBeNull();
  });
});

describe('the diary', () => {
  const q: Question = { moment: { kind: 'struggle', file: 'src/a.ts', minutes: 134, subject: 'Fix', commit: 'aaa' }, line: 'Kya toot gaya tha?', speech: null };
  const clip = { type: 'answer-audio', bytes: new Uint8Array([1]), mimeType: 'audio/wav' } as const;

  it('hears an answer, lets the user correct it, and writes the post from it', async () => {
    const { c, calls, transcribe, diary, given } = make();
    expect(c.onQuestion(q)).toBe(true);
    expect(c.state).toMatchObject({ view: 'ask', phase: 'question', evidence: 'a.ts, 2 h 14 min', logged: false });
    c.handle(clip);
    expect(c.state).toMatchObject({ phase: 'hearing' });
    await tick();
    expect(transcribe).toHaveBeenCalledWith({ bytes: clip.bytes, mimeType: 'audio/wav' }, ['demo'], 'tamil');
    expect(c.state).toMatchObject({ phase: 'heard', heard: 'timezone galat tha' });
    expect(diary.all()).toEqual([]); // nothing is kept until the user says so
    c.handle({ type: 'answer', text: 'Timezone galat tha.' });
    expect(c.state).toMatchObject({ view: 'saved', waiting: 1, line: 'Likh liya! Diary mein ek kahani hai.' });
    expect(diary.all()).toMatchObject([{ kind: 'struggle', question: 'Kya toot gaya tha?', answer: 'Timezone galat tha.', commit: 'aaa', postedAt: null }]);

    c.handle({ type: 'write-post' });
    await tick();
    expect(given[0]).toMatchObject([{ answer: 'Timezone galat tha.' }]);
    calls[0]!.resolve(drafts);
    await tick();
    expect(c.state).toMatchObject({ view: 'draft', quotes: ['Timezone galat tha.'] });
    expect(diary.waiting()).toHaveLength(1);
    c.handle({ type: 'open', platform: 'x', text: 'edited' });
    await tick();
    expect(diary.waiting()).toHaveLength(0);
  });

  it('keeps the recording when Sarvam fails, so it can be tried again', async () => {
    const { c, transcribe } = make();
    c.onQuestion(q);
    transcribe.mockRejectedValueOnce(new Error('busy'));
    c.handle(clip);
    await tick();
    expect(c.state).toMatchObject({ phase: 'heard', problem: 'Sarvam is busy.', canRetry: true });
    c.handle({ type: 'hear-again' });
    await tick();
    expect(c.state).toMatchObject({ phase: 'heard', heard: 'timezone galat tha' });
  });

  it('does not interrupt a draft or an answer with another question', async () => {
    const { c, calls } = make();
    c.onQuestion(q);
    expect(c.onQuestion(q)).toBe(false);
    c.handle({ type: 'close' });
    c.onNudge(nudge);
    c.handle({ type: 'choose', platform: 'x' });
    calls[0]!.resolve(drafts);
    await tick();
    expect(c.onQuestion(q)).toBe(false);
  });

  it('shows entries newest first and forgets them', () => {
    const { c, diary } = make();
    for (const answer of ['one', 'two']) diary.add({ kind: 'logged', evidence: '', question: 'q', answer, commit: null });
    c.showDiary();
    expect(c.state).toMatchObject({ view: 'diary', waiting: 2, entries: [{ answer: 'two' }, { answer: 'one' }] });
    c.handle({ type: 'forget', id: diary.all()[0]!.id });
    expect(c.state).toMatchObject({ entries: [{ answer: 'two' }] });
  });
});

describe('clips', () => {
  const asked: Question = { moment: { kind: 'struggle', file: 'a.ts', minutes: 90, subject: 'Fix', commit: 'aaa' }, line: 'Kya hua?', speech: null, clip: CLIP };

  it('keeps the clip next to the answer and offers it with the post', async () => {
    const { c, calls, diary } = make();
    c.onQuestion(asked);
    expect(c.state).toMatchObject({ view: 'ask', clip: CLIP });
    c.handle({ type: 'answer', text: 'Timezone.' });
    expect(diary.all()).toMatchObject([{ answer: 'Timezone.', clip: CLIP }]);
    c.handle({ type: 'write-post' });
    await tick();
    calls[0]!.resolve(drafts);
    await tick();
    expect(c.state).toMatchObject({ view: 'draft', clip: CLIP });
    c.handle({ type: 'clip-remove' });
    expect(c.state).toMatchObject({ view: 'draft', clip: null });
  });

  it('keeps the clip of a question nobody answered, without counting it as a story', () => {
    const { c, diary } = make();
    c.onQuestion(asked);
    c.handle({ type: 'not-now' });
    expect(diary.all()).toMatchObject([{ answer: '', clip: CLIP }]);
    expect(diary.waiting()).toEqual([]);
    c.showDiary();
    expect(c.state).toMatchObject({ view: 'diary', clips: 1 });
    expect(diary.all()).toHaveLength(1);
  });

  it('writes nothing for an unanswered question without a clip', () => {
    const { c, diary } = make();
    c.onQuestion({ ...asked, clip: null });
    c.handle({ type: 'not-now' });
    expect(diary.all()).toEqual([]);
  });

  it('throws a clip away from the question or with its entry', () => {
    const { c, diary, deps } = make();
    c.onQuestion(asked);
    c.handle({ type: 'clip-remove' });
    expect(deps.binClip).toHaveBeenCalledWith(CLIP);
    expect(c.state).toMatchObject({ view: 'ask', clip: null });
    c.handle({ type: 'not-now' });
    expect(diary.all()).toEqual([]);
    c.onQuestion(asked);
    c.handle({ type: 'answer', text: 'x' });
    c.showDiary();
    c.handle({ type: 'forget', id: diary.all()[0]!.id });
    expect(deps.binClip).toHaveBeenCalledTimes(2);
  });

  it('cuts one short at a time, shows how far it is, and takes it into the post', async () => {
    const { c, deps, states, calls } = make();
    let done!: (r: { clip: typeof SHORT; moments: number }) => void;
    deps.film.mockImplementation((p) => { p(0.5); return new Promise((r) => { done = r; }); });
    c.handle({ type: 'make-short' });
    c.handle({ type: 'make-short' });
    expect(deps.film).toHaveBeenCalledTimes(1);
    expect(states).toContainEqual({ view: 'filming', part: 0.5 });
    c.handle({ type: 'close' });
    done({ clip: SHORT, moments: 3 });
    await tick();
    expect(c.state).toEqual({ view: 'short', clip: SHORT, moments: 3 });
    c.handle({ type: 'write-post' });
    await tick();
    calls[0]!.resolve(drafts);
    await tick();
    expect(c.state).toMatchObject({ view: 'draft', clip: SHORT });
  });
});
