import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ActivityContext, Brain, Tone, Trigger } from '../../src/shared/types';
import { EMPTY_STORE, Nudger, type Nudge, type NudgerOptions, type NudgeStore, type Question } from '../../src/watch/nudger';
import type { ProjectWatcher } from '../../src/watch/watcher';
import { sleep, TestRepo } from './helpers';

class FakeWatcher extends EventEmitter {
  start = async () => {};
  stop = () => {};
  fire(trigger: Trigger) {
    this.emit('activity', { trigger });
  }
}

const active: Nudger[] = [];
afterEach(() => active.splice(0).forEach((n) => n.stop()));

async function setup(r: TestRepo, over: { brain?: Partial<Brain>; cooldownMs?: number; state?: Partial<NudgeStore>; start?: boolean; options?: Partial<NudgerOptions> } = {}) {
  let state: NudgeStore = { ...EMPTY_STORE, ...over.state };
  const decided: ActivityContext[] = [];
  const tones: Tone[] = [];
  const brain: Brain = {
    isMock: true,
    decide: async (c) => (decided.push(c), { nudge: true, probability: 1 }),
    line: async (_c, tone) => (tones.push(tone), { text: 'Post?', spoken: 'Post?' }),
    speak: async () => null,
    ask: async (m) => ({ text: `${m.kind}?`, spoken: '' }),
    transcribe: async () => '',
    draft: async () => ({ posts: { hinglish: null, english: null }, sourceCommits: [] }),
    ...over.brain,
  };
  const watcher = new FakeWatcher();
  const n = new Nudger({
    repoPath: r.path, brain: () => brain, cooldownMs: over.cooldownMs ?? 60_000,
    store: { get: () => state, set: (s) => void (state = s) }, watcher: watcher as unknown as ProjectWatcher, ...over.options,
  });
  active.push(n);
  const nudges: Nudge[] = [];
  const problems: Error[] = [];
  n.on('nudge', (x) => nudges.push(x));
  const questions: Question[] = [];
  n.on('question', (x) => questions.push(x));
  n.on('problem', (e) => problems.push(e));
  if (over.start !== false) await n.start();
  return { n, watcher, questions, nudges, problems, decided, tones, state: () => state };
}
const subjects = (n?: Nudge) => n?.ctx.commits.map((c) => c.subject);

describe('Nudger', () => {
  it('skips old history, then nudges about the new commit', async () => {
    const r = new TestRepo();
    const root = r.commit('old');
    const t = await setup(r);
    expect(t.state()).toEqual({ lastNudgeAt: null, lastSeenHash: root, lastPostHash: root, asked: 0, lastQuestionAt: null });
    const next = r.commit('new');
    t.watcher.fire('commit');
    await vi.waitFor(() => expect(t.nudges).toHaveLength(1), 3000);
    expect(subjects(t.nudges[0])).toEqual(['new']);
    expect(t.nudges[0]).toMatchObject({ line: 'Post?', speech: null });
    expect(t.state().lastSeenHash).toBe(next);
    expect(t.state().lastNudgeAt).not.toBeNull();
  });

  it('asks about an undone approach instead of nudging, and not twice in a row', async () => {
    const r = new TestRepo();
    const text = (w: string) => Array.from({ length: 12 }, (_, i) => `${w} ${i}`).join('\n');
    r.commit('Start', { 'a.ts': text('one') });
    r.commit('Poll every minute', { 'a.ts': text('two') });
    const t = await setup(r);
    r.commit('Back to alarms', { 'a.ts': text('one') });
    t.watcher.fire('commit');
    await vi.waitFor(() => expect(t.questions).toHaveLength(1), 3000);
    expect(t.questions[0]).toMatchObject({ line: 'reverted?', moment: { abandoned: 'Poll every minute' } });
    r.commit('Poll again', { 'a.ts': text('two') });
    t.watcher.fire('commit');
    await sleep(600);
    expect(t.questions).toHaveLength(1);
    expect(t.nudges).toHaveLength(0); // the post waits for the nudge cooldown
  });

  it('resets a saved hash that belongs to another folder', async () => {
    const r = new TestRepo();
    const root = r.commit('old');
    const t = await setup(r, { state: { lastNudgeAt: null, lastSeenHash: 'a'.repeat(40) } });
    expect(t.state().lastSeenHash).toBe(root);
  });

  it('holds commits during the cooldown and includes them after it', async () => {
    const r = new TestRepo();
    r.commit('old');
    const t = await setup(r, { cooldownMs: 1200 });
    r.commit('a');
    t.watcher.fire('commit');
    await vi.waitFor(() => expect(t.nudges).toHaveLength(1), 3000);
    r.commit('b');
    t.watcher.fire('commit');
    r.commit('c');
    t.watcher.fire('commit');
    await sleep(200);
    expect(t.nudges).toHaveLength(1);
    await vi.waitFor(() => expect(t.nudges).toHaveLength(2), 4000);
    expect(subjects(t.nudges[1])).toEqual(['c', 'b']);
  });

  it('keeps commits pending after a no', async () => {
    const r = new TestRepo();
    r.commit('old');
    let yes = false;
    const decide = vi.fn(async () => ({ nudge: yes, probability: 0 }));
    const t = await setup(r, { brain: { decide } });
    r.commit('a');
    t.watcher.fire('commit');
    await vi.waitFor(() => expect(decide).toHaveBeenCalledTimes(1), 3000);
    await sleep(100);
    expect(decide).toHaveBeenCalledTimes(1);
    yes = true;
    r.commit('b');
    t.watcher.fire('commit');
    await vi.waitFor(() => expect(t.nudges).toHaveLength(1), 3000);
    expect(subjects(t.nudges[0])).toEqual(['b', 'a']);
  });

  it('collapses activity during an evaluation into one more', async () => {
    const r = new TestRepo();
    r.commit('old');
    let release = () => {};
    const gate = new Promise<void>((res) => (release = res));
    const decide = vi.fn(async () => (await gate, { nudge: false, probability: 0 }));
    const t = await setup(r, { brain: { decide } });
    r.commit('a');
    t.watcher.fire('commit');
    await vi.waitFor(() => expect(decide).toHaveBeenCalledTimes(1), 3000);
    t.watcher.fire('commit');
    t.watcher.fire('edit-burst');
    t.watcher.fire('commit');
    await sleep(600); // a commit is first checked for something to ask about
    expect(decide).toHaveBeenCalledTimes(1);
    release();
    await vi.waitFor(() => expect(decide).toHaveBeenCalledTimes(2), 3000);
    await sleep(200);
    expect(decide).toHaveBeenCalledTimes(2);
  });

  it('forces a nudge with recent commits, even in cooldown and unstarted', async () => {
    const r = new TestRepo();
    const head = r.commit('old');
    const t = await setup(r, { start: false, state: { lastNudgeAt: Date.now(), lastSeenHash: head } });
    await t.n.forceNudge();
    expect(subjects(t.nudges[0])).toEqual(['old']);
    expect(t.nudges[0]!.ctx.trigger).toBe('forced');
    expect(t.decided).toHaveLength(0);
  });

  it('gets pushier until a post is opened, counting the commits since', async () => {
    const r = new TestRepo();
    r.commit('old');
    const t = await setup(r, { cooldownMs: 0 });
    for (const name of ['a', 'b', 'c']) {
      r.commit(name);
      await t.n.forceNudge();
    }
    await t.n.posted();
    r.commit('d');
    await t.n.forceNudge();
    expect(t.tones.map((x) => [x.asked, x.unposted])).toEqual([[0, 1], [1, 2], [2, 3], [0, 1]]);
    expect(t.nudges.map((x) => x.level)).toEqual([0, 1, 2, 0]);
  });

  it('does not count when the last post is no longer in the history', async () => {
    const r = new TestRepo();
    r.commit('old');
    const t = await setup(r, { state: { lastPostHash: 'b'.repeat(40) } });
    await t.n.forceNudge();
    expect(t.tones[0]!.unposted).toBeNull();
  });

  it('reports failures and survives a broken voice', async () => {
    const r = new TestRepo();
    r.commit('old');
    let fail = true;
    const t = await setup(r, {
      brain: {
        line: async () => { if (fail) throw new Error('api down'); return { text: 'hi', spoken: 'hi' }; },
        speak: () => Promise.reject(new Error('no voice')),
      },
    });
    await t.n.forceNudge();
    expect(t.problems.map((e) => e.message)).toEqual(['api down']);
    expect(t.state().lastNudgeAt).toBeNull();
    fail = false;
    await t.n.forceNudge();
    expect(t.nudges).toHaveLength(1);
    expect(t.nudges[0]).toMatchObject({ speech: null, standIn: { text: 'hi', lang: 'hi-IN' } });
  });

  it('stays silent when stopped mid-evaluation', async () => {
    const r = new TestRepo();
    r.commit('old');
    const t = await setup(r, { brain: { line: async () => (await sleep(150), { text: 'late', spoken: 'late' }) } });
    const done = t.n.forceNudge();
    await sleep(80);
    t.n.stop();
    await done;
    expect(t.nudges).toHaveLength(0);
  });

  it('follows settings that change while it runs', async () => {
    const r = new TestRepo();
    r.commit('old');
    let minutes = 60;
    const speak = vi.fn(async () => null);
    const t = await setup(r, { brain: { speak }, state: { asked: 3, lastNudgeAt: Date.now() }, options: { pace: () => ({ question: 0, nudge: minutes * 60_000 }), pushy: () => false, voice: () => false } });
    r.commit('new');
    t.watcher.fire('commit');
    await sleep(400);
    expect(t.nudges).toHaveLength(0);
    minutes = 0;
    r.commit('newer');
    t.watcher.fire('commit');
    await vi.waitFor(() => expect(t.nudges).toHaveLength(1), 3000);
    expect(t.nudges[0]!.level).toBe(0);
    expect(t.tones[0]!.asked).toBe(0);
    expect(speak).not.toHaveBeenCalled();
    expect(t.nudges[0]!.standIn).toBeUndefined();
  });
});
