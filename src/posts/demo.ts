import type { ChatOptions } from '../core/sarvam';
import { xLength } from '../core/xlength';
import type { MemoryStore } from '../memory/store';
import type { Claim } from '../memory/types';
import type { Beat, PostEvidence, PostPlan } from './types';

export const demoProject = 'Tidepool';

const lines = {
  failure: 'The first version polled the whole tide feed and failed the refresh test.',
  approach: 'Tidepool now caches the tide forecast and refreshes only stale entries.',
  experiment: 'The same harbour fixture was used to benchmark both refresh approaches.',
  metric: 'Refresh time went from 84 ms to 42 ms on the same fixture.',
  success: 'The cached refresh passed the same test that the polling version failed.',
  learning: 'I learned to measure the refresh path before adding more timers.',
};
const hinglish = new Map([
  [lines.failure, 'Pehla version poori tide feed poll karta tha aur refresh test fail ho gaya.'],
  [lines.approach, 'Tidepool ab tide forecast cache karta hai aur sirf stale entries refresh karta hai.'],
  [lines.experiment, 'Dono refresh approaches ko same harbour fixture par benchmark kiya.'],
  [lines.metric, 'Same fixture par refresh time 84 ms se 42 ms ho gaya.'],
  [lines.success, 'Cached refresh ne wohi test pass kiya jo polling mein fail hua tha.'],
  [lines.learning, 'Maine seekha ki aur timers lagane se pehle refresh path ko measure karna chahiye.'],
]);

export function seedDemoPosts(store: MemoryStore) {
  const project = store.project({ root: demoProject, scope: '' });
  const first = 'a'.repeat(40), second = 'b'.repeat(40);
  const date = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
  store.enable(project, { head: null, roots: [] });
  store.discovered(project, [first, second], [second]);
  const claim = (kind: Claim['kind'], summary: string, detail = ''): Claim => ({
    kind, summary, detail, confidence: 'high', status: 'observed', evidence: ['bench'],
    approach: null, experiment: null, metric: null, outcome: null,
  });
  const commit = (hash: string, parents: string[], subject: string, at: string) => ({
    hash, parents, subject, body: '', authoredAt: at, committedAt: at,
  });
  store.completeCommit(project, commit(first, [], 'Test the polling refresh', date(5)), [],
    [{ id: 'bench', source: 'artifact', ref: 'test/refresh.test.ts', excerpt: lines.failure }], {
      aspects: [{ key: 'refresh', name: 'Forecast refresh', description: 'How Tidepool updates its cached tide forecast.', paths: ['src/refresh.ts'] }],
      events: [{ key: 'initial', title: 'Polling refresh fails the fixture', aspects: ['refresh'], questions: [],
        claims: [{ ...claim('outcome', lines.failure), outcome: 'failure', status: 'confirmed' }] }], relations: [],
    });
  const initial = store.postEvents(project, { limit: 1 })[0]!;
  store.completeCommit(project, commit(second, [first], 'Refresh stale forecasts only', date(2)), [],
    [{ id: 'bench', source: 'artifact', ref: 'bench/refresh.json', excerpt: 'Same harbour fixture: polling 84 ms, cached refresh 42 ms. ' + lines.success }], {
      aspects: [], events: [{ key: 'cache', title: 'Cached forecast refresh passes', aspects: ['refresh'], questions: [], claims: [
        { ...claim('approach', lines.approach), approach: { phase: 'introduced', rationale: null } },
        { ...claim('experiment', lines.experiment), experiment: { objective: 'Measure refresh time', configuration: 'Same harbour fixture', observations: lines.metric } },
        { ...claim('metric', lines.metric), metric: { name: 'Forecast refresh time', value: 42, unit: 'ms', conditions: 'Same harbour fixture' } },
        { ...claim('outcome', lines.success), outcome: 'success', status: 'confirmed' },
      ] }], relations: [{ from: 'cache', to: initial.id, kind: 'replaces', evidence: ['bench'], confidence: 'high' }],
    });
  store.addPostContext(project, lines.learning);
  return project;
}

const storyTitle: Record<PostPlan['post_type'], string> = {
  full_project: 'Tidepool’s faster forecast refresh', build_update: 'A smaller refresh loop for Tidepool',
  technical_deep_dive: 'How Tidepool refreshes its cache', failure_to_breakthrough: 'From failed polling to cached refresh',
  experiment_results: 'Benchmarking Tidepool’s refresh', learning_experience: 'Measure the refresh path first', feature_launch: 'Tidepool adds cached forecasts',
};
const categoryOrder: Record<PostPlan['post_type'], string[]> = {
  full_project: [lines.failure, lines.approach, lines.success, lines.metric], build_update: [lines.approach, lines.success],
  technical_deep_dive: [lines.approach, lines.metric], failure_to_breakthrough: [lines.failure, lines.success],
  experiment_results: [lines.experiment, lines.metric], learning_experience: [lines.learning], feature_launch: [lines.approach, lines.success],
};
const section: Partial<Record<PostEvidence['entity_type'], Beat>> = {
  approach: 'approaches', experiment: 'milestones', metric: 'outcomes', outcome: 'outcomes', conversation: 'learnings',
};

/** Puts sample responses through the same request, schema, evidence and export flow as live posts. */
export class DemoPostClient {
  async chat(options: ChatOptions) {
    switch (options.schema?.name) {
      case 'chirp_post_plan': {
        const { sources, category } = JSON.parse(options.user) as { sources: PostEvidence[]; category: string };
        return JSON.stringify({ theme: demoProject + ' · ' + category, audience: 'Developers', hook: '', question: '', hashtags: [],
          items: sources.slice(0, 14).map((source) => ({ source: source.entity_id, beat: section[source.entity_type] ?? 'milestones' })) });
      }
      case 'chirp_post_draft': {
        const { plan, facts, requiredTags } = JSON.parse(options.user) as { plan: PostPlan; facts: PostEvidence[]; requiredTags: string[] };
        const { platform, language, links } = plan.presentation;
        const preferred = categoryOrder[plan.post_type].flatMap((value) => facts.find((fact) => fact.text === value) ?? []);
        const chosen = preferred.length ? preferred : facts.filter((fact) => fact.entity_type !== 'event_relation').slice(0, 1);
        const lead = '[sample] ' + storyTitle[plan.post_type];
        const tail = [links[0], requiredTags.join(' ')].filter(Boolean).join('\n');
        const parts = [lead];
        for (const fact of chosen) {
          const line = language === 'hinglish' ? hinglish.get(fact.text) ?? fact.text : fact.text;
          if (platform === 'linkedin' || xLength([...parts, line, tail].filter(Boolean).join('\n\n')) <= 280) parts.push(line);
        }
        return JSON.stringify({ text: [...parts, tail].filter(Boolean).join('\n\n') });
      }
      case 'chirp_post_verify': {
        const { draft, facts } = JSON.parse(options.user) as { draft: string; facts: PostEvidence[] };
        const normalize = (value: string) => value.toLowerCase().trim().replace(/[.!?]+$/, '');
        const parts = new Set(draft.split(/\r?\n/).map(normalize).filter(Boolean));
        const used = facts.filter((fact) => parts.has(normalize(fact.text)) || parts.has(normalize(hinglish.get(fact.text) ?? fact.text)));
        const titles = new Set(Object.values(storyTitle).map((title) => normalize('[sample] ' + title)));
        const known = new Set(used.flatMap((fact) => [normalize(fact.text), normalize(hinglish.get(fact.text) ?? fact.text)]));
        const supported = !!used.length && [...parts].every((part) =>
          known.has(part) || titles.has(part) || /^(?:[#@][\w]+(?:\s+|$))+$/.test(part) || part.startsWith('https://'));
        return JSON.stringify({ supported, reason: supported ? '' : 'Sample edits must keep the supplied evidence sentences.',
          used_sources: used.map((fact) => fact.entity_id) });
      }
      default: throw new Error('Unsupported demo post request');
    }
  }
}
