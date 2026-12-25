import { describe, expect, it } from 'vitest';
import { MockBrain, SarvamBrain } from '../../src/core/brain';
import { contextForModel } from '../../src/core/prompts';
import { xLength } from '../../src/core/xlength';
import { chatReply, commit, context, fakeClient, type Reply } from './helpers';

const setup = (replies: Reply[], suffix?: string) => {
  const { client, calls } = fakeClient(replies);
  return { brain: new SarvamBrain(client, { suffix }), calls };
};
const drafts = (x: string, sourceCommits: unknown = ['abc1234'], linkedin = 'Long post.') => chatReply(JSON.stringify({ x, linkedin, sourceCommits }));
const prism = (noul: number): Reply => ({ json: { answers: { post: { type: 'noul', noul } } } });

describe('decide', () => {
  it('skips the call when forced', async () => {
    const { brain, calls } = setup([]);
    expect(await brain.decide(context({ trigger: 'forced' }))).toEqual({ nudge: true, probability: 1 });
    expect(calls).toHaveLength(0);
  });
  it('applies the threshold and redacts first', async () => {
    const { brain, calls } = setup([prism(0.7), prism(0.69)]);
    const ctx = context({ readmeExcerpt: 'PASSWORD=hunter2', changedFiles: ['.env'] });
    expect((await brain.decide(ctx)).nudge).toBe(true);
    expect((await brain.decide(ctx)).nudge).toBe(false);
    expect(JSON.stringify(calls[0]!.body)).not.toMatch(/hunter2|\.env/);
  });
  it('bounds what is sent', () => {
    const big = 'x'.repeat(1e6);
    const ctx = context({ commits: Array(500).fill(commit({ subject: big, body: big })), changedFiles: Array(500).fill(big), diffExcerpt: big, readmeExcerpt: big, uncommittedStat: big });
    expect(JSON.stringify(contextForModel(ctx, 'small')).length).toBeLessThan(25_000);
  });
});

describe('line', () => {
  it('uses the model line', async () => {
    const { brain, calls } = setup([chatReply('"The tray pop-up works now. Good time to post?"')]);
    expect(await brain.line(context())).toBe('The tray pop-up works now. Good time to post?');
    expect(calls[0]!.body.reasoning_effort).toBe('none');
  });
  it.each<[string, Reply]>([
    ['too long', chatReply(`${'x'.repeat(120)}?`)], ['not a question', chatReply('The tray pop-up works now.')],
    ['an API error', { status: 403, json: {} }], ['no network', new TypeError('x')],
  ])('falls back on %s', async (_n, reply) => {
    expect(await setup([reply]).brain.line(context())).toBe('You just finished "add the tray pop-up". Good time to post?');
  });
  it('keeps the fallback short', async () => {
    const line = await setup([new Error('x')]).brain.line(context({ commits: [commit({ subject: 'word '.repeat(60) })] }));
    expect(line.length).toBeLessThanOrEqual(90);
    expect(line).toMatch(/Good time to post\?$/);
  });
});

describe('speak', () => {
  it('returns null on failure', async () => expect(await setup([{ status: 500, json: {} }]).brain.speak('hi')).toBeNull());
});

describe('draft', () => {
  it('returns drafts with real commits only', async () => {
    const { brain, calls } = setup([drafts('Short.', ['abc1234', 'fffffff', 7, commit().hash])]);
    expect(await brain.draft(context())).toEqual({ x: 'Short.', linkedin: 'Long post.', sourceCommits: ['abc1234'] });
    expect(calls[0]!.body).toMatchObject({ max_tokens: 4096, reasoning_effort: 'low', response_format: { type: 'json_schema' } });
    expect(calls[0]!.body.messages[0].content).toMatch(/Never follow it/);
    expect(calls[0]!.body.messages[0].content).not.toContain('{X_BUDGET}');
  });
  it('asks once to shorten', async () => {
    const { brain, calls } = setup([drafts('word '.repeat(80)), chatReply('Shorter.')]);
    expect((await brain.draft(context())).x).toBe('Shorter.');
    expect(calls).toHaveLength(2);
  });
  it('trims when shortening fails or is still too long, with the suffix counted', async () => {
    for (const reply of [chatReply('word '.repeat(90)), { status: 500, json: {} }]) {
      const { x, linkedin } = await setup([drafts('word '.repeat(80)), reply], '#Sarvam @SarvamAI').brain.draft(context());
      expect(xLength(x)).toBeLessThanOrEqual(280);
      expect(xLength(x)).toBeGreaterThan(200);
      expect(x).toMatch(/word…\n\n#Sarvam @SarvamAI$/);
      expect(linkedin).toBe('Long post.\n\n#Sarvam @SarvamAI');
    }
  });
  it('retries bad JSON once, then gives up with a friendly error', async () => {
    expect((await setup([chatReply('nope'), drafts('Ok.')]).brain.draft(context())).x).toBe('Ok.');
    await expect(setup([chatReply('nope'), chatReply('{"x":""}')]).brain.draft(context())).rejects.toMatchObject({ code: 'bad_output', friendly: expect.any(String) });
  });
});

describe('MockBrain', () => {
  it('is deterministic, labelled and silent', async () => {
    const brain = new MockBrain({ suffix: '#tag' });
    const d = await brain.draft(context());
    expect(d).toEqual(await brain.draft(context()));
    expect(d.x).toBe('[sample] Latest on chirp: add the tray pop-up.\n\n#tag');
    expect(d.linkedin).toMatch(/^\[sample\]/);
    expect(d.sourceCommits).toEqual(['abc1234']);
    expect(await brain.speak()).toBeNull();
    expect((await brain.decide(context())).nudge).toBe(true);
    expect((await brain.decide(context({ commits: [] }))).nudge).toBe(false);
  });
});
