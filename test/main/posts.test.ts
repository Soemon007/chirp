import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatOptions } from '../../src/core/sarvam';
import { MemoryStore } from '../../src/memory/store';
import { PostService } from '../../src/posts/service';
import { DemoPostClient, seedDemoPosts } from '../../src/posts/demo';
import { categories } from '../../src/posts/types';
import type { PostRequest } from '../../src/posts/types';
import type { Claim } from '../../src/memory/types';

describe('grounded post generation', () => {
  let store: MemoryStore;
  let project: string;
  let conversation: string;
  let chat: ReturnType<typeof vi.fn<(options: ChatOptions) => Promise<string>>>;
  let service: PostService;
  const request: PostRequest = { category: 'learning_experience', platform: 'x', language: 'english', tone: 'personal_technical' };
  const draft = 'I learned that batching updates reduced contention. #BuildInPublic';

  beforeEach(() => {
    store = new MemoryStore(':memory:');
    project = store.project({ root: '/fixture', scope: '' });
    store.enable(project, { head: null, roots: [] });
    store.addPostContext(project, 'I learned that batching updates reduced contention.');
    conversation = store.diary(project)[0]!.id;
    chat = vi.fn(async (options: ChatOptions) => {
      switch (options.schema?.name) {
        case 'chirp_post_plan': return JSON.stringify({
          theme: 'Batching updates', audience: 'Developers', hook: 'A practical learning', question: '', hashtags: [],
          items: [{ source: 'another-project-record', beat: 'learnings' }, { source: conversation, beat: 'learnings' }],
        });
        case 'chirp_post_draft': return JSON.stringify({ text: draft });
        case 'chirp_post_verify': return JSON.stringify({ supported: true, reason: '', used_sources: [conversation] });
      }
      throw new Error('Unexpected model request');
    });
    service = new PostService(store, project, { chat }, '#BuildInPublic');
  });

  afterEach(() => store.close());

  it('builds a scoped plan, reuses it on LinkedIn, and purges the plan when the diary evidence is forgotten', async () => {
    const result = await service.start(request);
    if (result.kind !== 'ready') throw new Error('Expected a draft');
    expect(result.draft.text).toBe(draft);
    expect(result.draft.evidence.map((item) => item.source)).toEqual(['conversation · ' + conversation]);
    const saved = store.readPostPlan(project, result.id);
    expect(saved?.plan).toMatchObject({ schema_version: '1.0', project_id: project, narrative: { learnings: [
      { evidence_refs: [{ entity_type: 'conversation', entity_id: conversation }] },
    ] } });
    expect(await service.generate(result.id, 'linkedin', 'hinglish')).toMatchObject({ text: draft });
    expect(new PostService(store, project, { chat }, '#BuildInPublic').resume(result.id))
      .toMatchObject({ request: { platform: 'linkedin', language: 'hinglish' }, draft: { text: draft } });
    expect(chat.mock.calls.filter(([options]) => options.schema?.name === 'chirp_post_plan')).toHaveLength(1);
    store.forget(project, conversation);
    expect(store.readPostPlan(project, result.id)).toBeNull();
    await expect(service.generate(result.id, 'x', 'english')).rejects.toThrow('evidence has changed');
  });

  it('guards an edited export against invented numbers, links, and missing campaign tags', async () => {
    const result = await service.start(request);
    if (result.kind !== 'ready') throw new Error('Expected a draft');
    const verify = (text: string) => service.validate(result.id, 'x', 'english', text);
    await expect(verify('I measured a 99% improvement. #BuildInPublic')).rejects.toThrow('number outside');
    await expect(verify(draft + ' https://example.test/added')).rejects.toThrow('not approved');
    await expect(verify('I learned to batch updates.')).rejects.toThrow('campaign tag');
    await expect(verify(draft + ' ' + 'a'.repeat(300))).rejects.toThrow('280');
  });

  it('binds a video to the latest verified revision of its selected draft variant', async () => {
    const result = await service.start(request);
    if (result.kind !== 'ready') throw new Error('Expected a draft');
    const revision = result.draft.revisionId!;
    expect(service.videoSource(result.id, revision).facts.map((fact) => fact.entity_id)).toEqual([conversation]);
    await service.generate(result.id, 'linkedin', 'hinglish');
    expect(service.videoSource(result.id, revision).draftId).toBe(revision);
    const next = await service.validate(result.id, 'x', 'english', draft);
    expect(() => service.videoSource(result.id, revision)).toThrow('Verify and save');
    expect(service.videoSource(result.id, next.revisionId!).fingerprint).toBeTruthy();
    store.forget(project, conversation);
    expect(() => service.videoSource(result.id, next.revisionId!)).toThrow('evidence has changed');
  });

  it('returns the Quick draft condition without sending disabled or insufficient project memory', async () => {
    store.disable(project);
    expect(await service.start(request)).toMatchObject({ kind: 'insufficient' });
    store.enable(project, { head: null, roots: [] });
    expect(await service.start({ ...request, category: 'failure_to_breakthrough' })).toMatchObject({ kind: 'insufficient' });
    expect(chat).not.toHaveBeenCalled();
  });

  it('supports the seven categories with scoped evidence and truthful milestone coverage', async () => {
    const hash = 'a'.repeat(40);
    const at = '2026-11-04T12:00:00.000Z';
    store.discovered(project, [hash], [hash]);
    const technical = { status: 'observed', confidence: 'high', evidence: ['bench'], detail: '',
      approach: null, experiment: null, metric: null, outcome: null } satisfies Omit<Claim, 'kind' | 'summary'>;
    const library = [
      { ...technical, kind: 'approach', summary: 'Introduced background batching', approach: { phase: 'introduced', rationale: null } },
      { ...technical, kind: 'experiment', summary: 'Compared queue behavior', experiment: { objective: 'Measure batching', configuration: 'fixture', observations: '' } },
      { ...technical, kind: 'metric', summary: 'Queue latency was 42 ms', metric: { name: 'latency', value: 42, unit: 'ms', conditions: 'fixture' } },
      { ...technical, kind: 'outcome', summary: 'The initial queue failed', status: 'confirmed', outcome: 'failure' },
    ] satisfies Claim[];
    store.completeCommit(project, { hash, parents: [], authoredAt: at, committedAt: at, subject: 'Queue', body: '' }, [],
      [{ id: 'bench', source: 'artifact', ref: 'results.json', excerpt: 'Queue latency measured 42 ms.' }], {
        aspects: [{ key: 'queue', name: 'Queue', description: 'Job processing', paths: [] }],
        events: [
          { key: 'start', title: 'Try the queue', claims: library, aspects: ['queue'], questions: [] },
          { key: 'end', title: 'Finish the queue', claims: [{ ...technical, kind: 'outcome', summary: 'The revised queue worked',
            status: 'confirmed', outcome: 'success' }], aspects: ['queue'], questions: [] },
        ], relations: [{ from: 'start', to: 'end', kind: 'results_in', confidence: 'medium', evidence: ['bench'] }],
      });
    const aspectId = store.aspects(project)[0]!.id;
    let selected: string[] = [];
    chat.mockImplementation(async (options) => {
      const name = options.schema?.name;
      if (name === 'chirp_post_plan') {
        const facts = (JSON.parse(options.user) as { sources: { entity_id: string }[] }).sources;
        selected = facts.map((source) => source.entity_id);
        return JSON.stringify({ theme: 'A queue change', audience: 'Developers', hook: 'Queue work', question: '', hashtags: [],
          items: selected.map((source) => ({ source, beat: 'milestones' })) });
      }
      if (name === 'chirp_post_draft') return JSON.stringify({ text: 'A note about queue development. #BuildInPublic' });
      return JSON.stringify({ supported: true, reason: '', used_sources: [selected[0]] });
    });
    const categories = ['full_project', 'build_update', 'technical_deep_dive', 'failure_to_breakthrough',
      'experiment_results', 'learning_experience', 'feature_launch'] as const;
    for (const category of categories) {
      const result = await service.start({ ...request, category, ...(category === 'technical_deep_dive' ? { aspectId } : {}) });
      expect(result.kind, category).toBe('ready');
      if (category === 'full_project' && result.kind === 'ready') expect(result.draft.coverage).toContain('2026-11-04');
    }
  });

  it('runs the npm demo story and both platform variants with local sample responses', async () => {
    const sample = seedDemoPosts(store);
    const demo = new PostService(store, sample, new DemoPostClient(), '#BuildInPublic');
    const aspectId = demo.options().aspects[0]!.id;
    for (const category of Object.keys(categories) as PostRequest['category'][]) {
      const result = await demo.start({ ...request, category, aspectId: category === 'technical_deep_dive' ? aspectId : undefined });
      expect(result.kind, category).toBe('ready');
      if (result.kind !== 'ready') continue;
      expect(result.draft.text).toContain('[sample]');
      expect(result.draft.evidence.length).toBeGreaterThan(0);
      if (category === 'experiment_results') {
        expect(result.draft.text).toContain('84 ms to 42 ms');
        const variant = await demo.generate(result.id, 'linkedin', 'hinglish');
        expect(variant.text).toContain('84 ms se 42 ms');
        expect(variant.evidence.some((item) => item.references?.includes('bench/refresh.json'))).toBe(true);
      }
    }
  });
});
