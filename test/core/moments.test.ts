import { expect, it } from 'vitest';
import { MockBrain, SarvamBrain } from '../../src/core/brain';
import { evidence, fallbackQuestion } from '../../src/core/moments';
import { SarvamClient } from '../../src/core/sarvam';
import type { DiaryEntry, Moment } from '../../src/shared/types';
import { chatReply, context, fakeClient, KEY } from './helpers';

const struggle: Moment = { kind: 'struggle', file: 'src/a.ts', minutes: 134, subject: 'Fix alerts', commit: 'abc1234' };
const reverted: Moment = { kind: 'reverted', file: 'src/a.ts', abandoned: 'feat: add Redis cache.', commit: 'abc1234' };
const entry: DiaryEntry = { id: '1', at: '2026-12-25T10:00:00Z', kind: 'struggle', evidence: 'a.ts, 2 h 14 min', question: 'Kya tha?', answer: 'API_KEY=hunter2222 galat thi, do ghante gaye', commit: 'abc1234', postedAt: null, clip: null };
const line = (text: string, spoken: string) => chatReply(JSON.stringify({ text, spoken }));

it('has a plain question for each moment, and never claims extra time', () => {
  expect(fallbackQuestion(struggle, 'hinglish')).toEqual({ text: '2 ghante, ek file. Kya toot gaya tha?', spoken: '2 घंटे, एक file। क्या टूट गया था?' });
  expect(fallbackQuestion({ ...struggle, minutes: 58 }, 'english').text).toBe('55 minutes, one file. What broke?');
  expect(fallbackQuestion(reverted, 'hinglish').text).toBe('"add Redis cache" hata diya. Kya kaam nahi aaya?');
  expect(fallbackQuestion({ kind: 'results', file: 'r.json', metric: { name: 'accuracy', before: '0.71', after: '0.84' } }, 'english').text).toBe('Accuracy went from 0.71 to 0.84. What changed?');
  expect(evidence(struggle)).toBe('a.ts, 2 h 14 min');
});

it('uses the model\'s question only when its numbers are true', async () => {
  const good = line('2 ghante alerts pe. Kya atka tha?', '2 घंटे alerts पे। क्या अटका था?');
  const invented = line('5 ghante alerts pe. Kya atka tha?', '5 घंटे alerts पे। क्या अटका था?');
  const { client, calls } = fakeClient([good, invented]);
  const brain = new SarvamBrain(client);
  expect((await brain.ask(struggle, 'tides', 'hinglish')).text).toBe('2 ghante alerts pe. Kya atka tha?');
  expect((await brain.ask(struggle, 'tides', 'hinglish')).text).toBe('2 ghante, ek file. Kya toot gaya tha?');
  expect(calls[0]!.body.messages[1].content).toContain('"time_on_it":"2 hours"');
  await brain.ask({ kind: 'logged' }, 'tides', 'hinglish'); // no call: the queue is empty
  expect(calls).toHaveLength(2);
});

it('sends a clip as multipart and returns the words', async () => {
  let sent: any;
  const client = new SarvamClient(KEY, (async (url: string, init: any) => {
    sent = { url, ...init };
    return new Response(JSON.stringify({ transcript: ' timezone galat tha ' }));
  }) as unknown as typeof fetch);
  expect(await client.transcribe({ bytes: new Uint8Array([1, 2]), mimeType: 'audio/wav' }, ['tides', 'tides', ''])).toBe('timezone galat tha');
  expect(sent.url).toBe('https://api.sarvam.ai/speech-to-text');
  expect(sent.headers).toEqual({ 'api-subscription-key': KEY }); // fetch adds the multipart type itself
  const form: FormData = sent.body;
  expect([form.get('model'), form.get('mode'), form.get('keyterms')]).toEqual(['saaras:v4', 'translit', '["tides"]']);
  expect((form.get('file') as File).size).toBe(2);
  expect(form.has('language_code')).toBe(false); // Saaras tells Hindi and English apart by itself
});

it('tells Saaras when the answer is in Tamil or Marathi', async () => {
  for (const [hears, code] of [['tamil', 'ta-IN'], ['marathi', 'mr-IN']] as const) {
    let form!: FormData;
    const client = new SarvamClient(KEY, (async (_url: string, init: any) => {
      form = init.body;
      return new Response(JSON.stringify({ transcript: 'ok' }));
    }) as unknown as typeof fetch);
    expect(await new SarvamBrain(client).transcribe({ bytes: new Uint8Array([1]), mimeType: 'audio/wav' }, [], hears)).toBe('ok');
    expect([form.get('language_code'), form.get('mode')]).toEqual([code, 'translit']);
  }
});

it('writes from the diary, with secrets taken out', async () => {
  const post = chatReply(JSON.stringify({ x: 'Post', linkedin: 'Long', sourceCommits: ['abc1234'] }));
  const { client, calls } = fakeClient([post, post]);
  await new SarvamBrain(client).draft(context(), [entry]);
  const prompt: string = calls[0]!.body.messages[1].content;
  expect(prompt).toContain('do ghante gaye');
  expect(prompt).not.toContain('hunter2222');
  const mock = await new MockBrain().draft(context(), [entry]);
  expect(mock.posts.hinglish!.x).toContain('do ghante gaye');
  expect(mock.sourceCommits).toEqual(['abc1234']);
});
