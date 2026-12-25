import type { ActivityContext, CommitInfo } from '../../src/shared/types';
import { SarvamClient } from '../../src/core/sarvam';

export const KEY = 'test-key-abc123';

export function commit(over: Partial<CommitInfo> = {}): CommitInfo {
  return {
    hash: 'abc1234def5678900000000000000000000000aa', shortHash: 'abc1234', subject: 'feat(ui): add the tray pop-up.', body: '',
    date: '2026-12-25T10:00:00Z', filesChanged: 2, insertions: 10, deletions: 1, ...over,
  };
}

export function context(over: Partial<ActivityContext> = {}): ActivityContext {
  return {
    projectName: 'chirp', branch: 'main', trigger: 'commit', commits: [commit()], uncommittedStat: '',
    changedFiles: ['src/a.ts'], diffExcerpt: '', readmeExcerpt: '', ...over,
  };
}

export interface Call { url: string; headers: Record<string, string>; body: any; signal: AbortSignal }
export type Reply = { status?: number; json?: unknown; text?: string } | Error;

export const chatReply = (content: string | null, finish_reason = 'stop'): Reply => ({
  json: { choices: [{ message: { content }, finish_reason }] },
});

/** A client whose fetch answers from a queue and records what was sent. */
export function fakeClient(replies: Reply[], key = KEY) {
  const calls: Call[] = [];
  const queue = [...replies];
  const client = new SarvamClient(key, (async (url: string, init: any) => {
    calls.push({ url, headers: init.headers, body: JSON.parse(init.body), signal: init.signal });
    const r = queue.shift();
    if (!r) throw new Error('unexpected call');
    if (r instanceof Error) throw r;
    return new Response(r.text ?? JSON.stringify(r.json), { status: r.status ?? 200 });
  }) as unknown as typeof fetch);
  client.backoffMs = [0, 0];
  return { client, calls };
}
