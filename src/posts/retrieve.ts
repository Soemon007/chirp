import type { MemoryStore } from '../memory/store';
import type { StoredEvent } from '../memory/types';
import { redactSecrets } from '../core/redact';
import type { PostEvidence, PostRequest } from './types';

export const storyWeights = { human: .25, evidence: .25, significance: .20, coherence: .20, novelty: .10 };

function score(event: StoredEvent, anchor?: string) {
  const kinds = new Set(event.claims.map((claim) => claim.kind));
  const observed = event.claims.some((claim) => ['confirmed', 'observed', 'corrected'].includes(claim.status));
  return storyWeights.human * Number(!!event.reflections.length || kinds.has('learning')) +
    storyWeights.evidence * (observed ? 1 : event.claims.length ? .5 : 0) +
    storyWeights.significance * Math.min(1, kinds.size / 3) +
    storyWeights.coherence * (anchor === event.id ? 1 : event.aspects.length ? .75 : .4) +
    storyWeights.novelty * (event.claims.some((claim) => claim.approach?.phase === 'introduced') ? 1 : .4);
}

const safe = (text: string, limit = 500) => redactSecrets(text).trim().slice(0, limit);
const distinct = (events: StoredEvent[]) => [...new Map(events.map((event) => [event.id, event])).values()];

export function retrieveStory(store: MemoryStore, project: string, request: PostRequest, contextEvent?: string) {
  const coverage = store.postCoverage(project);
  const aspects = store.aspects(project, false);
  const from = request.from ? new Date(request.from).toISOString() : undefined;
  const to = request.to ? new Date(request.to).toISOString() : undefined;
  if (from && to && from >= to) throw new Error('Choose an end date after the start date.');
  if (request.aspectId && !aspects.some((aspect) => aspect.id === request.aspectId)) throw new Error('Choose an aspect in this project.');
  const selection = { from, to, aspectIds: request.aspectId ? [request.aspectId] : undefined };
  const selected = request.eventId ? store.postEvents(project, { ...selection, eventIds: [request.eventId], limit: 1 })[0] : undefined;
  if (request.eventId && !selected) throw new Error('Choose an event within the selected scope.');

  let pool: StoredEvent[];
  if (request.category === 'full_project') {
    const perAspect = aspects.slice(0, 18).flatMap((aspect) => {
      const ids = store.postAspectRollup(project, aspect.id, () => {
        const options = { aspectIds: [aspect.id], limit: 5 };
        const candidates = distinct([...store.postEvents(project, { ...options, oldest: true }), ...store.postEvents(project, options)]);
        const ranked = [...candidates].sort((a, b) => score(b) - score(a));
        return distinct([...(candidates[0] ? [candidates[0]] : []), ...ranked.slice(0, 2)]).map((event) => event.id);
      });
      return ids.length ? store.postEvents(project, { eventIds: ids, limit: 3, oldest: true }) : [];
    });
    const oldest = store.postEvents(project, { oldest: true, limit: 4 });
    const latest = store.postEvents(project, { limit: 8 });
    pool = distinct([...oldest, ...latest.slice(0, 3), ...perAspect, ...latest]);
  } else {
    pool = store.postEvents(project, { ...selection, limit: 30 });
    const anchors = selected ? [selected] : [...pool].sort((a, b) => suitability(request.category, b) - suitability(request.category, a) || score(b) - score(a)).slice(0, 2);
    if (request.category !== 'build_update') {
      const seen = new Set(anchors.map((event) => event.id));
      let frontier = [...seen];
      for (let depth = 0; depth < 2 && frontier.length; depth++) {
        frontier = [...new Set(frontier.flatMap((id) => store.postRelations(project, id, 6)
          .filter((relation) => relation.kind !== 'related_to')
          .map((relation) => relation.from === id ? relation.to : relation.from)))].filter((id) => !seen.has(id)).slice(0, 12);
        frontier.forEach((id) => seen.add(id));
      }
      const related = seen.size ? store.postEvents(project, { eventIds: [...seen], from, to, limit: 18 }) : [];
      pool = distinct([...anchors, ...related, ...(!selected && request.category === 'technical_deep_dive' ? pool.slice(0, 6) : [])]);
    }
  }
  const context = contextEvent ? store.postEvents(project, { eventIds: [contextEvent], limit: 1 }) : [];
  const max = request.category === 'full_project' ? 24 : 12;
  const ranked = [...pool].sort((a, b) => suitability(request.category, b) - suitability(request.category, a) || score(b, selected?.id) - score(a, selected?.id));
  const representatives = request.category === 'full_project' ? pool.slice(0, 18) : selected ? [selected] : [];
  const events = distinct([...context, ...representatives, ...ranked]).slice(0, max)
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id));
  const evidence = collectEvidence(store, project, events);
  return { events, evidence, coverage, score: ranked[0] ? score(ranked[0], selected?.id) : 0 };
}

function suitability(category: PostRequest['category'], event: StoredEvent) {
  switch (category) {
    case 'technical_deep_dive': return Number(event.claims.some((claim) => claim.kind === 'approach'));
    case 'failure_to_breakthrough': return Number(event.claims.some((claim) => !!claim.outcome));
    case 'experiment_results': return Number(event.claims.some((claim) => claim.kind === 'experiment' || claim.kind === 'metric'));
    case 'learning_experience': return Number(!!event.reflections.length || event.claims.some((claim) => claim.kind === 'learning'));
    case 'feature_launch': return Number(event.claims.some((claim) => claim.approach?.phase === 'introduced' || claim.outcome === 'success'));
    default: return 0;
  }
}

export function collectEvidence(store: MemoryStore, project: string, events: StoredEvent[]): PostEvidence[] {
  const known = new Set(events.map((event) => event.id));
  const perEvent = events.map((event) => {
    const replaced = store.postReplaced(project, event.id);
    const reflections: PostEvidence[] = store.postReflections(project, event.id).map((reply) => ({
      entity_type: 'conversation', entity_id: reply.id, eventId: event.id, text: safe(reply.text, 1000),
      detail: '', status: 'developer statement', at: reply.at, conversationIds: [reply.id],
      references: ['Diary answer · ' + reply.at.slice(0, 10)],
    }));
    const claims: PostEvidence[] = event.claims.filter((claim) => claim.status !== 'rejected' && claim.evidenceSources.length).map((claim) => ({
      entity_type: claim.kind, entity_id: claim.id, eventId: event.id, text: safe(claim.summary),
      detail: safe([claim.detail, ...claim.evidenceSources.slice(0, 2).map((source) => source.excerpt ?? '')].join('\n'), 450),
      at: event.occurredAt, status: replaced && claim.kind === 'approach' ? 'historical' : claim.status,
      references: [...new Set(claim.evidenceSources.map((source) => source.source === 'conversation'
        ? 'Diary answer' : source.source === 'commit' ? 'Commit ' + source.ref.slice(0, 12) : safe(source.ref, 140)))],
      conversationIds: claim.evidenceSources.filter((source) => source.source === 'conversation').map((source) => source.ref),
      ...(claim.metric ? { metric: { name: safe(claim.metric.name), value: claim.metric.value, unit: safe(claim.metric.unit), conditions: safe(claim.metric.conditions) } } : {}),
      ...(claim.outcome ? { outcome: claim.outcome } : {}),
    }));
    const relations: PostEvidence[] = store.postRelations(project, event.id, 8)
      .filter((r) => known.has(r.from) && known.has(r.to) && r.from === event.id && r.evidenceIds.length)
      .map((r) => ({ entity_type: 'event_relation', entity_id: r.id, eventId: event.id,
        text: safe(r.kind + ' → ' + (events.find((target) => target.id === r.to)?.title ?? 'related event')),
        detail: '', status: r.status, at: event.occurredAt, conversationIds: [], relatedEventId: r.to }));
    return [...claims.slice(0, 6), ...reflections, ...relations];
  });
  const collected: PostEvidence[] = [];
  for (let rank = 0; rank < 18 && collected.length < 85; rank++) {
    for (const group of perEvent) {
      if (group[rank]) collected.push(group[rank]!);
      if (collected.length === 85) break;
    }
  }
  return collected;
}
