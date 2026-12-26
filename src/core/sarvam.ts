import type { Recording, Speech } from '../shared/types';

const BASE = 'https://api.sarvam.ai';
const RETRYABLE = new Set([429, 502, 503]);

export class SarvamError extends Error {
  override name = 'SarvamError';
  constructor(
    message: string,
    /** HTTP status, or 0 when no usable response arrived. */
    readonly status: number,
    readonly code?: string,
    /** One plain sentence that can be shown to the user as is. */
    readonly friendly: string = friendlyFor(status, code),
  ) {
    super(message);
  }
}

function friendlyFor(status: number, code?: string): string {
  if (code === 'timeout') return 'Sarvam took too long to answer. Try again.';
  if (code === 'bad_output') return "Sarvam's answer came back incomplete. Try again.";
  if (status === 0) return "Can't reach Sarvam. Check your internet connection.";
  if (status === 402 || code?.startsWith('insufficient_quota')) return 'Your Sarvam account is out of credits.';
  if (status === 401 || status === 403) return "Sarvam didn't accept the API key. Check it and try again.";
  if (status === 429 || status === 503) return 'Sarvam is busy right now. Try again in a minute.';
  if (status >= 500) return 'Sarvam had a problem on its side. Try again in a minute.';
  return "Sarvam couldn't handle that request.";
}

export interface ChatOptions {
  system: string;
  user: string;
  maxTokens: number;
  effort?: 'none' | 'low' | 'medium' | 'high' | 'max';
  /** Ask for JSON that matches this schema. */
  schema?: { name: string; schema: object };
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface YesNoOptions {
  state: string | object;
  instructions: string;
  yes: string;
  no: string;
  timeoutMs?: number;
}

export class SarvamClient {
  /** Waits before the first and second retry. Tests set it to zeros. */
  backoffMs: readonly number[] = [600, 1800];

  readonly #key: string;
  readonly #fetch: typeof fetch;

  constructor(apiKey: string, fetchImpl: typeof fetch = fetch) {
    this.#key = apiKey.trim();
    this.#fetch = fetchImpl;
  }

  /** Returns the message text. An empty or cut-off answer is retried once with twice the tokens. */
  async chat(o: ChatOptions): Promise<string> {
    let reason = '';
    for (const maxTokens of [o.maxTokens, o.maxTokens * 2]) {
      const res = await this.#post(
        '/v1/chat/completions',
        {
          model: 'sarvam-105b',
          messages: [
            { role: 'system', content: o.system },
            { role: 'user', content: o.user },
          ],
          reasoning_effort: o.effort ?? 'low',
          max_tokens: maxTokens,
          ...(o.schema && { response_format: { type: 'json_schema', json_schema: { ...o.schema, strict: true } } }),
        },
        o.timeoutMs ?? 60_000,
        { Authorization: `Bearer ${this.#key}` },
        o.signal,
      );
      const choice = res?.choices?.[0];
      const content = choice?.message?.content;
      if (choice?.finish_reason !== 'length' && typeof content === 'string' && content.trim()) return content.trim();
      reason = choice?.finish_reason === 'length' ? 'hit max_tokens' : 'no content';
    }
    throw new SarvamError(`Sarvam chat: ${reason}`, 0, 'bad_output');
  }

  /** Prism: probability that the answer is yes, 0..1. */
  async yesNo(o: YesNoOptions): Promise<number> {
    const res = await this.#post(
      '/v2/systemone',
      {
        model: 'sarvam-prism',
        state: o.state,
        questions: { post: { type: 'noul', instructions: o.instructions, criteria: { true: o.yes, false: o.no } } },
      },
      o.timeoutMs ?? 15_000,
    );
    const p: unknown = res?.answers?.post?.noul;
    if (typeof p !== 'number' || !(p >= 0 && p <= 1)) throw new SarvamError('Sarvam Prism: no probability', 0, 'bad_output');
    return p;
  }

  async tts(text: string, language: 'hi-IN' | 'en-IN' = 'en-IN', timeoutMs = 15_000, signal?: AbortSignal): Promise<Speech> {
    const res = await this.#post(
      '/text-to-speech',
      { text, language_code: language, model: 'bulbul:v4-flash', speaker: 'ishita_enhi_companion', output_audio_codec: 'mp3' },
      timeoutMs,
      undefined,
      signal,
    );
    const base64: unknown = res?.audios?.[0];
    if (typeof base64 !== 'string' || !base64) throw new SarvamError('Sarvam TTS: no audio', 0, 'bad_output');
    return { mimeType: 'audio/mpeg', base64 };
  }

  /** Saaras: what was said, Hindi words in Roman letters. The clip may be 30 seconds at most. */
  async transcribe(r: Recording, names: string[] = [], timeoutMs = 30_000): Promise<string> {
    const form = new FormData();
    form.append('file', new Blob([r.bytes as Uint8Array<ArrayBuffer>], { type: r.mimeType }), 'answer.wav');
    form.append('model', 'saaras:v4');
    form.append('mode', 'translit');
    const keyterms = [...new Set(names.map((n) => n.trim()).filter((n) => n && n.length <= 64))].slice(0, 50);
    if (keyterms.length) form.append('keyterms', JSON.stringify(keyterms));
    const res = await this.#post('/speech-to-text', form, timeoutMs);
    if (typeof res?.transcript !== 'string') throw new SarvamError('Sarvam STT: no transcript', 0, 'bad_output');
    return res.transcript.trim();
  }

  async #post(path: string, body: object, timeoutMs: number, headers: Record<string, string> = {}, signal?: AbortSignal): Promise<any> {
    // fetch quotes an illegal header value in its own error, so catch a mangled key before it gets there.
    if (!/^[\x21-\x7e]+$/.test(this.#key)) throw new SarvamError('Malformed API key', 403, 'bad_key');
    const doFetch = this.#fetch;

    for (let attempt = 0; ; attempt++) {
      signal?.throwIfAborted();
      let status: number;
      let text: string;
      try {
        const res = await doFetch(BASE + path, {
          method: 'POST',
          // fetch sets the multipart boundary itself.
          headers: { ...(body instanceof FormData ? {} : { 'Content-Type': 'application/json' }), 'api-subscription-key': this.#key, ...headers },
          body: body instanceof FormData ? body : JSON.stringify(body),
          signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
        });
        status = res.status;
        text = await res.text();
      } catch (e) {
        signal?.throwIfAborted();
        const timedOut = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
        throw new SarvamError(`Sarvam ${path}: ${timedOut ? 'timed out' : 'network error'}`, 0, timedOut ? 'timeout' : 'network');
      }

      let json: any = null;
      try {
        json = JSON.parse(text);
      } catch {
        // Proxies answer in HTML; handled below.
      }
      if (status >= 200 && status < 300) {
        if (json === null) throw new SarvamError(`Sarvam ${path}: response was not JSON`, 0, 'bad_output');
        return json;
      }

      const code = typeof json?.error?.code === 'string' ? json.error.code : undefined;
      const wait = this.backoffMs[attempt];
      if (RETRYABLE.has(status) && !code?.startsWith('insufficient_quota') && wait !== undefined && attempt < 2) {
        await new Promise((r) => setTimeout(r, wait));
        continue;
      }
      const detail = String(json?.error?.message ?? 'request failed').replaceAll(this.#key, '[redacted]').slice(0, 300);
      throw new SarvamError(`Sarvam ${path} ${status}: ${detail}`, status, code);
    }
  }
}
