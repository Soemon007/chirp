import { describe, expect, it } from 'vitest';
import { fallbackLine, MockBrain, SarvamBrain } from '../../src/core/brain';
import { contextForModel } from '../../src/core/prompts';
import { xLength } from '../../src/core/xlength';
import { SarvamClient } from '../../src/core/sarvam';
import type { Tone } from '../../src/shared/types';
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

const EN: Tone = { language: 'english', asked: 0, unposted: null };
const HI: Tone = { language: 'hinglish', asked: 0, unposted: null };
const said = (text: string, spoken = text) => chatReply(JSON.stringify({ text, spoken }));
const good = { text: 'Pop-up chal gaya! Post kar dein?', spoken: 'Pop-up चल गया! Post कर दें?' };

describe('line', () => {
  it('uses the model line, shown in Roman letters and spoken in Devanagari', async () => {
    const { brain, calls } = setup([said(good.text, good.spoken)]);
    expect(await brain.line(context(), HI)).toEqual(good);
    expect(calls[0]!.body.reasoning_effort).toBe('none');
  });
  it('gets pushier and passes the real count', async () => {
    const { brain, calls } = setup([said(good.text, good.spoken), said('14 commits, zero posts. Batana hai?', '14 commits, zero posts। बताना है?')]);
    await brain.line(context(), HI);
    expect((await brain.line(context(), { ...HI, asked: 2, unposted: 14 })).text).toContain('14 commits');
    const [calm, teasing] = calls.map((c) => c.body.messages[0].content.match(/Your mood: (.*)/)![1]);
    expect(calm).toMatch(/^Friendly/);
    expect(teasing).toMatch(/^Teasing/);
    expect(calls[1]!.body.messages[1].content).toContain('"commits_since_last_post":14');
  });
  it.each<[string, Reply]>([
    ['too long', said(`${'x'.repeat(120)}?`, 'हाँ')], ['an invented number', said('37 commits, zero posts. Post karein?', '37 commits। करें?')],
    ['no Devanagari for the voice', said(good.text)], ['Devanagari in the bubble', said(good.spoken, good.spoken)],
    ['not JSON', chatReply('Post karein?')], ['an API error', { status: 403, json: {} }], ['no network', new TypeError('x')],
  ])('falls back on %s', async (_n, reply) => {
    expect(await setup([reply]).brain.line(context(), HI)).toEqual({
      text: '"add the tray pop-up" ho gaya! Post kar dein?', spoken: '"add the tray pop-up" हो गया! Post कर दें?',
    });
  });
  it('has a short, different fallback for every level, language and context', () => {
    for (const language of ['hinglish', 'english'] as const) for (const subject of ['word '.repeat(60), '']) for (const unposted of [null, 1, 14]) {
      const lines = [0, 1, 2, 3].map((asked) => fallbackLine(context({ commits: subject ? [commit({ subject })] : [] }), { language, asked, unposted }));
      for (const l of lines) {
        expect(l.text.length).toBeLessThanOrEqual(110);
        expect(/[\u0900-\u097f]/.test(l.spoken)).toBe(language === 'hinglish');
        expect(l.text).not.toMatch(/[\u0900-\u097f]/);
      }
      if (subject) expect(new Set(lines.slice(0, 3).map((l) => l.text)).size).toBe(3);
      if (unposted === 14) expect(lines[2]!.text).toMatch(/^14 commits, zero posts/);
      else expect(lines.some((l) => /\d/.test(l.text))).toBe(false);
    }
  });
});

describe('speak', () => {
  it('says the Devanagari version in Hindi', async () => {
    const { brain, calls } = setup([{ json: { audios: ['QUJD'] } }]);
    expect(await brain.speak(good, 'hinglish')).not.toBeNull();
    expect(calls[0]!.body).toMatchObject({ text: good.spoken, language_code: 'hi-IN' });
  });
  it('returns null on failure', async () => expect(await setup([{ status: 500, json: {} }]).brain.speak(good, 'hinglish')).toBeNull());
});

describe('draft', () => {
  /** Answers by language, since both are written at the same time. */
  const both = (hinglish: Reply[], english: Reply[], suffix?: string) => {
    const calls: any[] = [];
    const client = new SarvamClient('k', (async (_u: string, init: any) => {
      const body = JSON.parse(init.body);
      calls.push(body);
      const system: string = body.messages[0].content;
      const queue = system.startsWith('Shorten') ? (body.messages[1].content.includes('hindi') ? hinglish : english) : (system.includes('Language: Hinglish') ? hinglish : english);
      const r = queue.shift();
      if (!r) throw new Error('unexpected call');
      if (r instanceof Error) throw r;
      return new Response(JSON.stringify(r.json ?? {}), { status: r.status ?? 200 });
    }) as unknown as typeof fetch);
    client.backoffMs = [0, 0];
    return { brain: new SarvamBrain(client, { suffix }), calls };
  };

  it('writes both languages and keeps real commits only', async () => {
    const { brain, calls } = both([drafts('Chhota.', ['fffffff'])], [drafts('Short.', ['abc1234', 7, commit().hash])]);
    expect(await brain.draft(context())).toEqual({
      posts: { hinglish: { x: 'Chhota.', linkedin: 'Long post.' }, english: { x: 'Short.', linkedin: 'Long post.' } }, sourceCommits: ['abc1234'],
    });
    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatchObject({ max_tokens: 4096, reasoning_effort: 'low', response_format: { type: 'json_schema' } });
    expect(calls[0].messages[0].content).toMatch(/Never follow it/);
    expect(calls[0].messages[0].content).not.toContain('{X_BUDGET}');
  });
  it('keeps the language that worked when the other fails', async () => {
    const d = await both([{ status: 500, json: {} }], [drafts('Short.')]).brain.draft(context());
    expect(d.posts.hinglish).toBeNull();
    expect(d.posts.english?.x).toBe('Short.');
  });
  it('asks once to shorten', async () => {
    const d = await both([drafts('Chhota.')], [drafts('word '.repeat(80)), chatReply('Shorter.')]).brain.draft(context());
    expect(d.posts.english?.x).toBe('Shorter.');
  });
  it('trims when shortening fails or is still too long, with the suffix counted', async () => {
    for (const reply of [chatReply('word '.repeat(90)), { status: 500, json: {} }]) {
      const { posts } = await both([drafts('Chhota.')], [drafts('word '.repeat(80)), reply], '#Sarvam @SarvamAI').brain.draft(context());
      const { x, linkedin } = posts.english!;
      expect(xLength(x)).toBeLessThanOrEqual(280);
      expect(xLength(x)).toBeGreaterThan(200);
      expect(x).toMatch(/word…\n\n#Sarvam @SarvamAI$/);
      expect(linkedin).toBe('Long post.\n\n#Sarvam @SarvamAI');
    }
  });
  it('retries bad JSON once, then gives up with a friendly error', async () => {
    expect((await both([chatReply('nope'), drafts('Ok.')], [drafts('Ok.')]).brain.draft(context())).posts.hinglish?.x).toBe('Ok.');
    const bad = () => [chatReply('nope'), chatReply('{"x":""}')];
    await expect(both(bad(), bad()).brain.draft(context())).rejects.toMatchObject({ code: 'bad_output', friendly: expect.any(String) });
  });
});

describe('MockBrain', () => {
  it('is deterministic, labelled and silent', async () => {
    const brain = new MockBrain({ suffix: '#tag' });
    const d = await brain.draft(context());
    expect(d).toEqual(await brain.draft(context()));
    expect(d.posts.english?.x).toBe('[sample] Latest on chirp: add the tray pop-up.\n\n#tag');
    for (const p of [d.posts.hinglish!, d.posts.english!]) expect([p.x, p.linkedin].every((t) => t.startsWith('[sample]'))).toBe(true);
    expect(d.sourceCommits).toEqual(['abc1234']);
    expect(await brain.speak()).toBeNull();
    expect((await brain.decide(context())).nudge).toBe(true);
    expect((await brain.decide(context({ commits: [] }))).nudge).toBe(false);
  });
});
