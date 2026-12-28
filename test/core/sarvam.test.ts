import { describe, expect, it } from 'vitest';
import { SarvamError } from '../../src/core/sarvam';
import { chatReply, fakeClient, KEY } from './helpers';

const ask = { system: 's', user: 'u', maxTokens: 100 };
const failure = async (p: Promise<unknown>): Promise<SarvamError> => {
  const e = await p.then(() => null, (e: unknown) => e);
  expect(e).toBeInstanceOf(SarvamError);
  return e as SarvamError;
};
const err = (status: number, code = 'x', message = 'nope') => ({ status, json: { error: { message, code } } });

describe('SarvamClient', () => {
  it('sends chat with both auth headers and a strict schema', async () => {
    const { client, calls } = fakeClient([chatReply(' hi ')]);
    expect(await client.chat({ ...ask, effort: 'none', schema: { name: 'n', schema: { type: 'object' } } })).toBe('hi');
    expect(calls[0]).toMatchObject({
      url: 'https://api.sarvam.ai/v1/chat/completions',
      headers: { Authorization: `Bearer ${KEY}`, 'api-subscription-key': KEY },
      body: {
        model: 'sarvam-105b', reasoning_effort: 'none', max_tokens: 100,
        messages: [{ role: 'system', content: 's' }, { role: 'user', content: 'u' }],
        response_format: { type: 'json_schema', json_schema: { name: 'n', schema: { type: 'object' }, strict: true } },
      },
    });
    expect(calls[0]!.signal).toBeInstanceOf(AbortSignal);
  });

  it('sends only the fields Prism accepts', async () => {
    const { client, calls } = fakeClient([{ json: { answers: { post: { type: 'noul', noul: 0.93 } } } }]);
    expect(await client.yesNo({ state: { a: 1 }, instructions: 'q', yes: 'y', no: 'n' })).toBe(0.93);
    expect(calls[0]!.url).toBe('https://api.sarvam.ai/v2/systemone');
    expect(calls[0]!.body).toEqual({
      model: 'sarvam-prism', state: { a: 1 },
      questions: { post: { type: 'noul', instructions: 'q', criteria: { true: 'y', false: 'n' } } },
    });
  });

  it('requests a JSON-only Sarvam 105B Director reply through Token Factory V2', async () => {
    const { client, calls } = fakeClient([chatReply('{"E1":"none"}')]);
    const schema = { name: 'shot_choices', schema: { type: 'object' } };
    expect(await client.directVideoChat({ ...ask, schema })).toBe('{"E1":"none"}');
    expect(calls[0]).toMatchObject({
      url: 'https://api.sarvam.ai/v2/chat/completions',
      body: { model: 'sarvam-105b', reasoning_effort: 'none', temperature: 0,
        response_format: { type: 'json_schema', json_schema: { ...schema, strict: true } } },
    });
  });

  it('sends TTS and returns mp3', async () => {
    const { client, calls } = fakeClient([{ json: { audios: ['QUJD'] } }]);
    expect(await client.tts('hello')).toEqual({ mimeType: 'audio/mpeg', base64: 'QUJD' });
    expect(calls[0]!.url).toBe('https://api.sarvam.ai/text-to-speech');
    expect(calls[0]!.body).toEqual({
      text: 'hello', language_code: 'en-IN', model: 'bulbul:v4-flash', speaker: 'ishita_enhi_companion', output_audio_codec: 'mp3',
    });
  });

  it('uses separate Clef and GLM contracts for an approved keyframe', async () => {
    const image = 'data:image/jpeg;base64,AAAB';
    const { client, calls } = fakeClient([
      { json: { answers: { relevance: { noul: 0.92 }, legibility: { noul: 0.85 } } } },
      chatReply('{"summary":"The Tidepool fixture displays a pass label."}'),
    ]);
    expect(await client.scoreKeyframe(image, 'Fixture')).toEqual({ relevance: 0.92, legibility: 0.85 });
    expect(await client.describeKeyframe(image)).toBe('The Tidepool fixture displays a pass label.');
    expect(calls[0]).toMatchObject({ url: 'https://api.sarvam.ai/v2/systemone', body: { model: 'clef', images: [image] } });
    expect(calls[1]).toMatchObject({ url: 'https://api.sarvam.ai/v2/chat/completions', body: { model: 'glm5.3-flash' } });
    expect(calls[1]!.body.messages[1].content[1]).toEqual({ type: 'image_url', image_url: { url: image } });
    const malformed = fakeClient([{ json: { answers: { relevance: { noul: 1.1 }, legibility: { noul: 0.4 } } } }]);
    await expect(malformed.client.scoreKeyframe(image, 'Fixture')).rejects.toMatchObject({ code: 'bad_output' });
  });

  it('retries 429, 502 and 503 at most twice', async () => {
    const ok = fakeClient([err(429), err(503), chatReply('ok')]);
    expect(await ok.client.chat(ask)).toBe('ok');
    const bad = fakeClient([err(502), err(502), err(502), chatReply('late')]);
    expect((await failure(bad.client.chat(ask))).status).toBe(502);
    expect(bad.calls).toHaveLength(3);
  });

  it.each([[400, /handle/], [402, /credits/], [403, /key/], [500, /problem/]])('does not retry %i', async (status, friendly) => {
    const { client, calls } = fakeClient([err(status)]);
    const e = await failure(client.chat(ask));
    expect(e).toMatchObject({ status, code: 'x' });
    expect(e.friendly).toMatch(friendly);
    expect(calls).toHaveLength(1);
  });

  it('does not retry an exhausted quota sent as 429', async () => {
    const { client, calls } = fakeClient([err(429, 'insufficient_quota_error')]);
    expect((await failure(client.chat(ask))).friendly).toMatch(/credits/);
    expect(calls).toHaveLength(1);
  });

  it('tells a timeout from a lost network', async () => {
    const t = fakeClient([Object.assign(new Error('t'), { name: 'TimeoutError' })]);
    expect((await failure(t.client.chat(ask))).friendly).toMatch(/too long/);
    const n = fakeClient([new TypeError('fetch failed')]);
    expect((await failure(n.client.chat(ask))).friendly).toMatch(/internet/);
  });

  it('never puts the key in an error', async () => {
    const e = await failure(fakeClient([err(403, 'x', `bad key ${KEY}`)]).client.chat(ask));
    expect(e.message).not.toContain(KEY);
    const broken = fakeClient([], 'my\nkey');
    const e2 = await failure(broken.client.chat(ask));
    expect(e2.message).not.toContain('my');
    expect(e2.friendly).toMatch(/key/);
    expect(broken.calls).toHaveLength(0);
  });

  it('retries a cut-off or empty answer once, with more tokens', async () => {
    const a = fakeClient([chatReply('half', 'length'), chatReply('whole')]);
    expect(await a.client.chat(ask)).toBe('whole');
    expect(a.calls.map((c) => c.body.max_tokens)).toEqual([100, 200]);
    const b = fakeClient([chatReply(null), chatReply(null)]);
    expect((await failure(b.client.chat(ask))).code).toBe('bad_output');
  });

  it('rejects malformed success bodies', async () => {
    expect((await failure(fakeClient([{ text: '<html>' }]).client.chat(ask))).code).toBe('bad_output');
    expect((await failure(fakeClient([{ json: {} }]).client.tts('x'))).code).toBe('bad_output');
    expect((await failure(fakeClient([{ json: { answers: {} } }]).client.yesNo({ state: '', instructions: '', yes: '', no: '' }))).code).toBe('bad_output');
  });
});
