import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseAction } from '../../src/main/actions';
import { Controller, type Nudge } from '../../src/main/controller';
import type { UiState } from '../../src/shared/ipc';
import type { ActivityContext, Drafts } from '../../src/shared/types';

const commit = (shortHash: string) => ({ hash: shortHash + '0', shortHash, subject: 'Fix', body: '', date: '', filesChanged: 1, insertions: 1, deletions: 0 });
const ctx: ActivityContext = {
  projectName: 'demo', branch: 'main', trigger: 'commit', commits: [commit('aaa'), commit('bbb')],
  uncommittedStat: '', changedFiles: ['a.ts'], diffExcerpt: 'x'.repeat(2048), readmeExcerpt: 'Demo',
};
const nudge: Nudge = { ctx, line: 'Nice.', speech: null };
const drafts: Drafts = { x: 'short', linkedin: 'long', sourceCommits: ['bbb'] };
const tick = () => vi.advanceTimersByTimeAsync(0);

function make() {
  const calls: { resolve(d: Drafts): void; reject(e: Error): void }[] = [];
  const log: string[] = [];
  const states: UiState[] = [];
  const deps = {
    push: (s: UiState) => { states.push(s); },
    brain: () => ({
      isMock: false,
      decide: vi.fn(), line: vi.fn(), speak: vi.fn(),
      draft: () => new Promise<Drafts>((resolve, reject) => calls.push({ resolve, reject })),
    }),
    redact: (c: ActivityContext) => c,
    friendly: () => 'Sarvam is busy.',
    isKeyProblem: (e: unknown) => (e as Error).message === '401',
    copy: (t: string) => { log.push(`copy ${t}`); },
    openExternal: vi.fn(async (u: string) => { log.push(`open ${u}`); }),
    forceNudge: vi.fn(async () => {}),
    setup: () => ({ hasKey: true, folder: 'f' }),
  };
  return { c: new Controller(deps), calls, log, states, deps };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('Controller', () => {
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
    expect(c.state).toEqual({ view: 'opened', platform: 'x' });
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
    expect(c.state).toEqual({ view: 'opened', platform: 'linkedin', pasteNeeded: true });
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
  });
  it.each([null, 'close', {}, { type: 'quit' }, { type: 'choose', platform: 'mastodon' }, { type: 'open', platform: 'x' },
    { type: 'open', platform: 'x', text: '  ' }, { type: 'open', platform: 'x', text: 'a'.repeat(10_001) }, { type: 'save-key', key: 3 }])('rejects %j', (raw) => {
    expect(parseAction(raw)).toBeNull();
  });
});
