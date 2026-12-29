import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { DiaryEntry } from '../shared/types';
import { priority, type ReplyAnalysis } from './analyze';
import type { FileChange } from './git';
import { claimTables, migrate } from './schema';
import {
  claimKinds, type Analysis, type Aspect, type AspectCandidate, type Claim, type ClaimKind, type Evidence,
  type GitCommit, type MemoryQuestion, type ProjectLocation, type StoredEvent,
} from './types';

type Row = Record<string, unknown>;
const json = <T>(value: unknown) => JSON.parse(String(value)) as T;
const now = () => new Date().toISOString();
const normalize = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const fingerprint = (value: string) => createHash('sha256').update(normalize(value)).digest('hex');
const oneWeek = 7 * 24 * 60 * 60 * 1000;
const day = 24 * 60 * 60 * 1000;
const questionWords = (text: string) => new Set(normalize(text).split(' ').filter((word) => word.length > 2));

function similarQuestion(a: Set<string>, b: Set<string>) {
  if (a.size < 4 || b.size < 4) return false;
  const shared = [...a].filter((word) => b.has(word)).length;
  return shared / (a.size + b.size - shared) >= 0.82;
}

export class MemoryStore {
  private readonly db: DatabaseSync;

  constructor(file: string) {
    this.db = new DatabaseSync(file);
    try { migrate(this.db); } catch (error) { this.db.close(); throw error; }
  }

  close() { this.db.close(); }
  private get(sql: string, ...args: SQLInputValue[]) { return this.db.prepare(sql).get(...args); }
  private all(sql: string, ...args: SQLInputValue[]) { return this.db.prepare(sql).all(...args); }
  private run(sql: string, ...args: SQLInputValue[]) { return this.db.prepare(sql).run(...args); }

  private transaction<T>(write: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = write();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  project(location: ProjectLocation) {
    this.run('INSERT INTO projects(id, root, scope, created_at) VALUES(?,?,?,?) ON CONFLICT(root,scope) DO NOTHING',
      randomUUID(), location.root, location.scope, now());
    return String(this.get('SELECT id FROM projects WHERE root=? AND scope=?', location.root, location.scope)!.id);
  }

  projectName(project: string) {
    const row = this.get('SELECT root,scope FROM projects WHERE id=?', project);
    return row ? String(row.scope || row.root).split(/[\\/]/u).filter(Boolean).at(-1) : undefined;
  }

  state(project: string) {
    const row = this.get('SELECT enabled, baseline, frontier, indexed, issue FROM projects WHERE id=?', project)!;
    const baseline = row.baseline === null ? null : json<{ head: string | null; roots: string[] }>(row.baseline);
    return {
      enabled: !!row.enabled, baseline, frontier: row.frontier === null ? [] : json<string[]>(row.frontier),
      indexed: !!row.indexed, issue: row.issue === null ? null : String(row.issue),
    };
  }

  enable(project: string, baseline: { head: string | null; roots: string[] }) {
    this.run('UPDATE projects SET enabled=1, baseline=COALESCE(baseline,?), frontier=COALESCE(frontier,?), issue=NULL WHERE id=?',
      JSON.stringify(baseline), JSON.stringify(baseline.roots), project);
  }

  disable(project: string) { this.run('UPDATE projects SET enabled=0, issue=NULL WHERE id=?', project); }
  resume(project: string, roots: string[]) {
    const state = this.state(project);
    if (!state.baseline) throw new Error('The project has no memory baseline');
    const baseline = { ...state.baseline, roots: [...new Set([...state.baseline.roots, ...roots])] };
    this.run('UPDATE projects SET enabled=1, baseline=?, issue=NULL WHERE id=?', JSON.stringify(baseline), project);
  }
  setIssue(project: string, issue: string | null) { this.run('UPDATE projects SET issue=? WHERE id=? AND issue IS NOT ?', issue, project, issue); }

  discovered(project: string, commits: string[], frontier: string[]) {
    this.transaction(() => {
      const at = now();
      const insert = this.db.prepare('INSERT OR IGNORE INTO commits(project_id, hash, observed_at) VALUES(?,?,?)');
      for (const hash of commits) insert.run(project, hash, at);
      this.run('UPDATE projects SET frontier=? WHERE id=?', JSON.stringify(frontier), project);
    });
  }

  nextCommit(project: string) {
    const row = this.get('SELECT hash, attempts, retry_at FROM commits WHERE project_id=? AND state<>? ORDER BY retry_at>? , id LIMIT 1',
      project, 'complete', Date.now());
    return row ? { hash: String(row.hash), attempts: Number(row.attempts), retryAt: Number(row.retry_at) } : null;
  }

  commitFailed(project: string, hash: string, attempts: number, issue: string) {
    this.run('UPDATE commits SET state=?, attempts=?, retry_at=?, issue=? WHERE project_id=? AND hash=?',
      'failed', attempts, Date.now() + Math.min(60_000 * 2 ** Math.min(attempts - 1, 8), day), issue, project, hash);
  }

  retry(project: string) {
    this.transaction(() => {
      this.run('UPDATE commits SET retry_at=0 WHERE project_id=? AND state=?', project, 'failed');
      this.run('UPDATE conversations SET retry_at=0 WHERE project_id=? AND analyzed_at IS NULL', project);
    });
  }

  aspects(project: string, includePaths = true): Aspect[] {
    const paths = new Map<string, string[]>();
    const mappings = includePaths ? this.all('SELECT aspect_id, path FROM aspect_files WHERE project_id=? AND active=1 ORDER BY path', project) : [];
    for (const row of mappings) {
      const id = String(row.aspect_id);
      const list = paths.get(id) ?? [];
      list.push(String(row.path));
      paths.set(id, list);
    }
    return this.all('SELECT id,key,name,description FROM aspects WHERE project_id=? ORDER BY name', project).map((row) => ({
      id: String(row.id), key: String(row.key), name: String(row.name), description: String(row.description),
      paths: paths.get(String(row.id)) ?? [],
    }));
  }

  private mapFile(project: string, aspect: string, path: string) {
    this.run('INSERT INTO aspect_files(project_id,aspect_id,path) VALUES(?,?,?) ON CONFLICT(aspect_id,path) DO UPDATE SET active=1',
      project, aspect, path);
  }

  private updateAspects(project: string, candidates: AspectCandidate[], changes: FileChange[]) {
    const aspects = this.aspects(project);
    const keys = new Map(aspects.map((aspect) => [aspect.key, aspect.id]));
    const names = new Map(aspects.map((aspect) => [normalize(aspect.name), aspect.id]));
    for (const entry of candidates) {
      const name = normalize(entry.name);
      const id = keys.get(entry.key) ?? names.get(name) ?? randomUUID();
      this.run('INSERT INTO aspects(id,project_id,key,name,description) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET description=excluded.description',
        id, project, entry.key, entry.name, entry.description);
      keys.set(entry.key, id);
      names.set(name, id);
      for (const path of entry.paths) this.mapFile(project, id, path);
    }
    for (const change of changes) {
      const previous = change.status.startsWith('R') ? change.previous : undefined;
      if (previous) {
        const matches = this.all('SELECT aspect_id FROM aspect_files WHERE project_id=? AND path=? AND active=1', project, previous);
        for (const match of matches) this.mapFile(project, String(match.aspect_id), change.path);
      }
      const removed = previous ?? (change.status === 'D' ? change.path : undefined);
      if (removed) this.run('UPDATE aspect_files SET active=0 WHERE project_id=? AND path=?', project, removed);
    }
    return keys;
  }

  seed(project: string, result: AspectCandidate[]) {
    this.transaction(() => {
      this.updateAspects(project, result, []);
      this.run('UPDATE projects SET indexed=1 WHERE id=?', project);
    });
  }

  private attachAspect(project: string, event: string, aspect: string) {
    this.run('INSERT OR IGNORE INTO event_aspects(project_id,event_id,aspect_id) VALUES(?,?,?)', project, event, aspect);
  }

  private addEvidence(project: string, event: string, sources: Evidence[]) {
    const keys = new Map<string, string>();
    for (const source of sources) {
      const id = randomUUID();
      this.run('INSERT INTO evidence(id,project_id,event_id,source,ref,excerpt) VALUES(?,?,?,?,?,?)',
        id, project, event, source.source, source.ref, source.excerpt ?? null);
      keys.set(source.id, id);
    }
    return keys;
  }

  private addClaim(project: string, event: string, claim: Claim, keys: Map<string, string>) {
    const id = randomUUID();
    this.run('INSERT INTO ' + claimTables[claim.kind] + '(id,project_id,event_id,payload) VALUES(?,?,?,?)',
      id, project, event, JSON.stringify({ ...claim, evidence: claim.evidence.flatMap((key) => keys.get(key) ?? []) }));
    return id;
  }

  private linkClaims(project: string, event: string) {
    const only = (kind: ClaimKind) => {
      const rows = this.all('SELECT id FROM ' + claimTables[kind] + ' WHERE project_id=? AND event_id=? LIMIT 2', project, event);
      return rows.length === 1 ? String(rows[0]!.id) : null;
    };
    const approach = only('approach');
    const experiment = only('experiment');
    const outcome = only('outcome');
    if (approach) this.run('UPDATE experiments SET approach_id=? WHERE project_id=? AND event_id=?', approach, project, event);
    if (experiment) this.run('UPDATE outcomes SET experiment_id=? WHERE project_id=? AND event_id=?', experiment, project, event);
    if (experiment || outcome) this.run('UPDATE metrics SET experiment_id=?, outcome_id=? WHERE project_id=? AND event_id=?', experiment, outcome, project, event);
  }

  completeCommit(project: string, commit: GitCommit, changes: FileChange[], sources: Evidence[], result: Analysis) {
    this.transaction(() => {
      if (this.get('SELECT state FROM commits WHERE project_id=? AND hash=?', project, commit.hash)?.state === 'complete') return;
      const at = now();
      const aspectIds = this.updateAspects(project, result.aspects, changes);
      const affected = new Set<string>();
      for (const path of changes.flatMap((change) => [change.path, ...(change.previous ? [change.previous] : [])])) {
        const rows = this.all('SELECT aspect_id FROM aspect_files WHERE project_id=? AND path=?', project, path);
        for (const row of rows) affected.add(String(row.aspect_id));
      }
      const eventIds = new Map<string, string>();
      const evidence = new Map<string, Map<string, string>>();
      const titles = new Set<string>();
      const recentQuestions = this.all('SELECT text FROM questions WHERE project_id=? ORDER BY created_at DESC LIMIT 80', project)
        .map((row) => questionWords(String(row.text)));
      const revert = /^This reverts commit ([0-9a-f]{64}|[0-9a-f]{40})\b/m.exec(commit.body)?.[1];
      const events = changes.length && revert && result.events.length === 0 ? [{
        key: 'git-revert', title: 'Revert a previous change', aspects: [], questions: [],
        claims: [{
          kind: 'approach', summary: 'Reversed a previously committed change.', detail: 'Git attributes the reversal to ' + revert + '.',
          status: 'observed', confidence: 'high', evidence: ['commit'], approach: { phase: 'modified', rationale: null },
          experiment: null, metric: null, outcome: null,
        } satisfies Claim],
      }] : result.events;
      for (const event of events) {
        const title = normalize(event.title);
        if (eventIds.has(event.key) || titles.has(title)) continue;
        titles.add(title);
        const id = randomUUID();
        eventIds.set(event.key, id);
        this.run('INSERT INTO development_events VALUES(?,?,?,?,?,?,?,?)', id, project, commit.hash, 'commit', event.title,
          commit.committedAt, at, at);
        const linked = event.aspects.flatMap((key) => aspectIds.get(key) ?? []);
        for (const aspect of linked.length ? new Set(linked) : affected) this.attachAspect(project, id, aspect);
        const keys = this.addEvidence(project, id, sources.filter((source) => event.claims.some((claim) => claim.evidence.includes(source.id)) ||
          result.relations.some((relation) => relation.from === event.key && relation.evidence.includes(source.id)) || (revert && source.id === 'commit')));
        evidence.set(id, keys);
        const claimIds = event.claims.map((claim) => this.addClaim(project, id, claim, keys));
        this.linkClaims(project, id);
        if (Date.now() - Date.parse(commit.committedAt) <= oneWeek) for (const item of event.questions) {
          const score = priority(item);
          if (score < 11 || item.missingContext === 0) continue;
          const index = item.claimIndex;
          const words = questionWords(item.text);
          if (recentQuestions.some((candidate) => similarQuestion(words, candidate))) continue;
          this.run('INSERT OR IGNORE INTO questions(id,project_id,event_id,fingerprint,text,score,claim_kind,claim_id,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
            randomUUID(), project, id, fingerprint(item.text), item.text, score, index === null ? null : event.claims[index]?.kind ?? null,
            index === null ? null : claimIds[index] ?? null, at);
          recentQuestions.push(words);
        }
      }
      for (const relation of result.relations) {
        const from = eventIds.get(relation.from);
        const to = eventIds.get(relation.to) ?? relation.to;
        if (!from || from === to || !this.get('SELECT id FROM development_events WHERE project_id=? AND id=?', project, to)) continue;
        const refs = relation.evidence.flatMap((key) => evidence.get(from)?.get(key) ?? []);
        if (!refs.length) continue;
        this.run('INSERT OR IGNORE INTO event_relations VALUES(?,?,?,?,?,?,?,?)',
          randomUUID(), project, from, to, relation.kind, relation.confidence, 'inferred', JSON.stringify(refs));
      }
      const from = eventIds.values().next().value;
      const revertEvidence = from && evidence.get(from)?.get('commit');
      if (revert && from && revertEvidence) {
        for (const target of this.all('SELECT id FROM development_events WHERE project_id=? AND commit_hash=?', project, revert)) {
          this.run('INSERT OR IGNORE INTO event_relations VALUES(?,?,?,?,?,?,?,?)', randomUUID(), project, from, String(target.id),
            'related_to', 'high', 'observed', JSON.stringify([revertEvidence]));
        }
      }
      this.run('UPDATE commits SET metadata=?, state=?, analyzed_at=?, issue=NULL WHERE project_id=? AND hash=?',
        JSON.stringify(commit), 'complete', at, project, commit.hash);
    });
  }

  nextQuestion(project: string): MemoryQuestion | null {
    this.run('UPDATE questions SET state=?,closed_at=? WHERE project_id=? AND state=? AND created_at<?',
      'expired', now(), project, 'pending', new Date(Date.now() - oneWeek).toISOString());
    const row = this.get(`SELECT q.id, q.event_id, q.text, e.commit_hash FROM questions q
      JOIN development_events e ON e.id=q.event_id WHERE q.project_id=? AND q.state='pending'
      ORDER BY q.score DESC, q.created_at DESC, q.id LIMIT 1`, project);
    return row ? { id: String(row.id), eventId: String(row.event_id), text: String(row.text), commit: row.commit_hash === null ? null : String(row.commit_hash) } : null;
  }

  expireDispatches(project: string) {
    this.run("UPDATE questions SET state='expired',closed_at=? WHERE project_id=? AND state='shown'", now(), project);
  }

  questionShown(project: string, id: string) {
    return this.run('UPDATE questions SET state=?,shown_at=? WHERE project_id=? AND id=? AND state=?', 'shown', now(), project, id, 'pending').changes === 1;
  }

  questionSkipped(project: string, id: string) {
    this.run('UPDATE questions SET state=?,closed_at=? WHERE project_id=? AND id=? AND state=?', 'skipped', now(), project, id, 'shown');
  }

  importDiary(project: string, source: string, entries: DiaryEntry[]) {
    this.transaction(() => {
      const receipt = this.run('INSERT OR IGNORE INTO diary_imports(project_id,source) VALUES(?,?)', project, source);
      if (receipt.changes === 0) return;
      for (const entry of entries) {
        if (this.get('SELECT id FROM forgotten_entries WHERE id=? UNION SELECT id FROM conversations WHERE id=?', entry.id, entry.id)) continue;
        this.addDiaryEntry(project, entry, null, false);
      }
    });
  }

  diaryImported(project: string, source: string) {
    return !!this.get('SELECT id FROM diary_imports WHERE project_id=? AND source=?', project, source);
  }

  hasDiaryEntry(id: string) {
    return !!this.get('SELECT id FROM forgotten_entries WHERE id=? UNION SELECT id FROM conversations WHERE id=?', id, id);
  }

  saveDiary(project: string, entry: DiaryEntry, question: string | null, analyze: boolean) {
    this.transaction(() => this.addDiaryEntry(project, entry, question, analyze));
  }

  private addDiaryEntry(project: string, entry: DiaryEntry, question: string | null, analyze: boolean) {
    const asked = question ? this.get('SELECT event_id FROM questions WHERE project_id=? AND id=?', project, question) : null;
    const linked = asked ? String(asked.event_id) : null;
    const event = randomUUID();
    const insertedAt = now();
    const origin = entry.answer.trim() ? 'conversation' : 'media';
    const commit = entry.commit && this.get('SELECT hash FROM commits WHERE project_id=? AND hash=?', project, entry.commit) ? entry.commit : null;
    this.run('INSERT INTO development_events VALUES(?,?,?,?,?,?,?,?)', event, project, commit, origin,
      entry.question || (entry.answer.trim() ? 'Developer reflection' : 'Screen recording'), entry.at, analyze ? null : insertedAt, insertedAt);
    this.run('INSERT INTO conversations(id,project_id,event_id,question_id,entry,occurred_at,analyzed_at) VALUES(?,?,?,?,?,?,?)',
      entry.id, project, event, linked ? question : null, JSON.stringify(entry), entry.at, analyze ? null : insertedAt);
    if (entry.clip) this.run('INSERT INTO event_media VALUES(?,?,?,?,?)', randomUUID(), project, event, entry.clip.file, 'recording');
    if (linked && entry.answer.trim()) {
      const keys = this.addEvidence(project, event, [{ id: 'answer', source: 'conversation', ref: entry.id }]);
      this.run('INSERT INTO event_relations VALUES(?,?,?,?,?,?,?,?)', randomUUID(), project, event, linked,
        'derived_from', 'high', 'observed', JSON.stringify([...keys.values()]));
      for (const row of this.all('SELECT aspect_id FROM event_aspects WHERE project_id=? AND event_id=?', project, linked)) {
        this.attachAspect(project, event, String(row.aspect_id));
      }
      this.run('UPDATE questions SET state=?,closed_at=? WHERE project_id=? AND id=?', 'answered', insertedAt, project, question);
      this.run("UPDATE questions SET state='expired',closed_at=? WHERE project_id=? AND state='pending' AND claim_id=(SELECT claim_id FROM questions WHERE id=?)",
        insertedAt, project, question);
    }
  }

  diary(project: string) {
    return this.all('SELECT entry FROM conversations WHERE project_id=? ORDER BY occurred_at,rowid', project)
      .map((row) => json<DiaryEntry>(row.entry));
  }

  forget(project: string, id: string) {
    this.transaction(() => {
      const row = this.get('SELECT event_id FROM conversations WHERE project_id=? AND id=?', project, id);
      if (!row) return;
      this.run('INSERT OR IGNORE INTO forgotten_entries VALUES(?,?)', id, project);
      this.run(`DELETE FROM story_candidates WHERE project_id=? AND id IN (
        SELECT story_id FROM post_plans WHERE project_id=? AND EXISTS (
          SELECT 1 FROM json_each(post_plans.dependencies, '$.conversationIds') WHERE value=?
        ))`, project, project, id);
      this.run('DELETE FROM development_events WHERE project_id=? AND id=?', project, String(row.event_id));
    });
  }

  posted(project: string, ids: string[]) {
    const at = now();
    this.transaction(() => {
      for (const id of ids) {
        const row = this.get('SELECT entry FROM conversations WHERE project_id=? AND id=?', project, id);
        if (!row) continue;
        const entry = json<DiaryEntry>(row.entry);
        if (!entry.postedAt) this.run('UPDATE conversations SET entry=? WHERE id=?', JSON.stringify({ ...entry, postedAt: at }), id);
      }
    });
  }

  private effectiveClaim(project: string, kind: ClaimKind, claim: string, base?: Claim) {
    const revision = this.get('SELECT payload FROM claim_revisions WHERE project_id=? AND claim_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1', project, claim);
    if (revision) return json<Claim>(revision.payload);
    if (base) return base;
    const row = this.get('SELECT payload FROM ' + claimTables[kind] + ' WHERE project_id=? AND id=?', project, claim);
    return row ? json<Claim>(row.payload) : null;
  }

  nextReply(project: string) {
    const row = this.get(`SELECT c.id,c.entry,c.attempts,q.claim_id,q.claim_kind,q.event_id,e.title
       FROM conversations c LEFT JOIN questions q ON q.id=c.question_id
       LEFT JOIN development_events e ON e.id=q.event_id
       WHERE c.project_id=? AND c.analyzed_at IS NULL AND c.retry_at<=? ORDER BY c.occurred_at LIMIT 1`, project, Date.now());
    if (!row) return null;
    const entry = json<DiaryEntry>(row.entry);
    const kind = claimKinds.find((key) => key === row.claim_kind);
    const target = kind && row.claim_id ? this.effectiveClaim(project, kind, String(row.claim_id)) : null;
    return { id: String(row.id), attempts: Number(row.attempts), answer: entry.answer, question: entry.question,
      target: target?.summary ?? null, context: row.title ? String(row.title) : null };
  }

  replyFailed(project: string, id: string, attempts: number, issue: string) {
    this.run('UPDATE conversations SET attempts=?, retry_at=?, issue=? WHERE project_id=? AND id=?',
      attempts, Date.now() + Math.min(60_000 * 2 ** Math.min(attempts - 1, 8), day), issue, project, id);
  }

  completeReply(project: string, id: string, result: ReplyAnalysis) {
    this.transaction(() => {
      const row = this.get('SELECT event_id,question_id FROM conversations WHERE project_id=? AND id=? AND analyzed_at IS NULL', project, id);
      if (!row) return;
      const event = String(row.event_id);
      const keys = this.addEvidence(project, event, [{ id: 'answer', source: 'conversation', ref: id }]);
      for (const claim of result.claims) this.addClaim(project, event, claim, keys);
      for (const key of result.aspects) {
        const aspect = this.get('SELECT id FROM aspects WHERE project_id=? AND key=?', project, key);
        if (aspect) this.attachAspect(project, event, String(aspect.id));
      }
      this.linkClaims(project, event);
      const q = this.get('SELECT claim_kind,claim_id,event_id FROM questions WHERE project_id=? AND id=?', project, row.question_id as string | null);
      const kind = claimKinds.find((key) => key === q?.claim_kind);
      if (kind && q?.claim_id && result.resolution !== 'none') {
        const base = this.effectiveClaim(project, kind, String(q.claim_id));
        const correction = result.resolution === 'correct';
        if (base && (!correction || result.correction)) {
          const status = correction ? 'corrected' : result.resolution === 'reject' ? 'rejected' : 'confirmed';
          const payload: Claim = { ...base, status, evidence: [...base.evidence, ...keys.values()] };
          if (correction) {
            const replacement = result.claims.find((claim) => claim.kind === kind);
            payload.summary = result.correction;
            payload.detail = replacement?.detail ?? '';
            payload.metric = replacement?.metric ?? null;
            payload.outcome = replacement?.outcome ?? null;
            payload.approach = replacement?.approach ?? (base.approach && { ...base.approach, rationale: null });
            payload.experiment = replacement?.experiment ?? null;
          }
          this.run('INSERT INTO claim_revisions VALUES(?,?,?,?,?,?,?,?)', randomUUID(), project, String(q.event_id),
            String(q.claim_id), kind, id, JSON.stringify(payload), now());
          this.run(`UPDATE post_plans SET stale=1 WHERE project_id=? AND EXISTS (
            SELECT 1 FROM json_each(post_plans.dependencies, '$.sourceIds') WHERE value=?
          )`, project, String(q.claim_id));
        }
      }
      const at = now();
      this.run('UPDATE conversations SET analyzed_at=?,issue=NULL WHERE id=?', at, id);
      this.run('UPDATE development_events SET analyzed_at=? WHERE id=?', at, event);
    });
  }

  history(project: string, paths: string[]) {
    const aspects = this.aspects(project);
    const relevant = aspects.filter((aspect) => aspect.paths.some((path) => paths.includes(path)));
    const others = aspects.filter((aspect) => !relevant.includes(aspect));
    const events = this.events(project, { aspectIds: relevant.map((aspect) => aspect.id), limit: 10 });
    return {
      aspects: [...relevant, ...others].slice(0, 25).map(({ key, name, description }) => ({ key, name, description })),
      recent: events.map(({ id, title, claims }) => ({ id, title: title.slice(0, 160),
        claims: claims.slice(0, 3).map(({ summary, status }) => ({ summary: summary.slice(0, 180), status })) })),
      recentQuestions: this.all("SELECT text,state FROM questions WHERE project_id=? AND state<>'expired' ORDER BY created_at DESC LIMIT 12", project),
    };
  }

  events(project: string, filter: { from?: string; to?: string; aspectIds?: string[]; eventIds?: string[]; limit?: number; oldest?: boolean; includePaths?: boolean } = {}): StoredEvent[] {
    const ids = filter.aspectIds ?? [];
    const where = ['e.project_id=?'];
    const args: SQLInputValue[] = [project];
    if (filter.from) { where.push('e.occurred_at>=?'); args.push(filter.from); }
    if (filter.to) { where.push('e.occurred_at<?'); args.push(filter.to); }
    if (ids.length) {
      where.push('EXISTS(SELECT 1 FROM event_aspects a WHERE a.event_id=e.id AND a.aspect_id IN (' + ids.map(() => '?').join(',') + '))');
      args.push(...ids);
    }
    if (filter.eventIds?.length) {
      where.push('e.id IN (' + filter.eventIds.map(() => '?').join(',') + ')');
      args.push(...filter.eventIds);
    }
    const limit = filter.limit === undefined ? '' : ' LIMIT ?';
    if (filter.limit !== undefined) args.push(Math.max(0, Math.floor(filter.limit)));
    const aspects = new Map(this.aspects(project, filter.includePaths).map((aspect) => [aspect.id, aspect]));
    const order = filter.oldest ? ' ASC' : ' DESC';
    return this.all('SELECT e.* FROM development_events e WHERE ' + where.join(' AND ') + ' ORDER BY e.occurred_at' + order + ',e.id' + limit, ...args)
      .map((row) => this.readEvent(project, row, aspects));
  }

  postEvents(project: string, filter: Parameters<MemoryStore['events']>[1] = {}) {
    return this.events(project, { ...filter, includePaths: false });
  }

  postCoverage(project: string) {
    const row = this.get('SELECT min(occurred_at) AS first,max(occurred_at) AS last FROM development_events WHERE project_id=?', project);
    return row?.first ? { from: String(row.first), to: String(row.last) } : null;
  }

  postAspectRollup(project: string, aspect: string, choose: () => string[]) {
    const revision = JSON.stringify(this.get(`SELECT count(*) AS total,max(e.rowid) AS latest,
      (SELECT max(r.rowid) FROM claim_revisions r JOIN event_aspects a ON a.event_id=r.event_id
        WHERE a.project_id=? AND a.aspect_id=?) AS revision
      FROM event_aspects a JOIN development_events e ON e.id=a.event_id
      WHERE a.project_id=? AND a.aspect_id=?`, project, aspect, project, aspect));
    const cached = this.get('SELECT event_ids FROM post_aspect_rollups WHERE project_id=? AND aspect_id=? AND revision=?', project, aspect, revision);
    if (cached) return json<string[]>(cached.event_ids);
    const ids = choose();
    this.run(`INSERT INTO post_aspect_rollups VALUES(?,?,?,?)
      ON CONFLICT(project_id,aspect_id) DO UPDATE SET revision=excluded.revision,event_ids=excluded.event_ids`,
      project, aspect, revision, JSON.stringify(ids));
    return ids;
  }

  postRelations(project: string, event: string, limit = 12) {
    return this.all("SELECT id,event_id,target_id,kind,status,evidence FROM event_relations WHERE project_id=? AND (event_id=? OR target_id=?) AND status<>'rejected' ORDER BY id LIMIT ?",
      project, event, event, limit).map((r) => ({ id: String(r.id), from: String(r.event_id), to: String(r.target_id),
        kind: String(r.kind), status: String(r.status), evidenceIds: json<string[]>(r.evidence) }));
  }

  postReflections(project: string, event: string) {
    return this.all('SELECT id,entry FROM conversations WHERE project_id=? AND event_id=? ORDER BY occurred_at LIMIT 4',
      project, event).flatMap((row) => {
      const entry = json<DiaryEntry>(row.entry);
      return entry.answer.trim() ? [{ id: String(row.id), text: entry.answer, at: entry.at }] : [];
    });
  }

  addPostContext(project: string, text: string) {
    const previous = this.get(`SELECT event_id FROM conversations WHERE project_id=?
      AND json_extract(entry,'$.question')='Context for a post' AND json_extract(entry,'$.answer')=? LIMIT 1`, project, text);
    if (previous) return String(previous.event_id);
    const at = now();
    const id = randomUUID();
    this.saveDiary(project, { id, at, kind: 'logged', answer: text, evidence: '', question: 'Context for a post',
      postedAt: null, clip: null, commit: null }, null, false);
    return String(this.get('SELECT event_id FROM conversations WHERE project_id=? AND id=?', project, id)!.event_id);
  }

  postReplaced(project: string, event: string) {
    return !!this.get("SELECT id FROM event_relations WHERE project_id=? AND target_id=? AND kind='replaces' AND status<>'rejected' LIMIT 1", project, event);
  }

  savePostPlan(project: string, category: string, scope: unknown, plan: unknown, dependencies: unknown,
    fingerprint: string, score: number, eventIds: string[]) {
    const id = randomUUID();
    this.transaction(() => {
      this.run('INSERT INTO story_candidates VALUES(?,?,?,?,?,?)', id, project, category, JSON.stringify(scope), score, fingerprint);
      for (const event of new Set(eventIds)) this.run('INSERT INTO story_events(project_id,story_id,event_id) VALUES(?,?,?)', project, id, event);
      this.run('INSERT INTO post_plans(id,project_id,story_id,created_at,version,payload,dependencies) VALUES(?,?,?,?,?,?,?)',
        id, project, id, now(), '1.0', JSON.stringify(plan), JSON.stringify(dependencies));
    });
    return id;
  }

  savePostDraft(project: string, plan: string, platform: string, language: string, text: string, validation: unknown, sources?: string[]) {
    const id = randomUUID();
    this.run('INSERT INTO post_drafts(id,project_id,plan_id,created_at,platform,language,text,validation,verified_sources) VALUES(?,?,?,?,?,?,?,?,?)',
      id, project, plan, now(), platform, language, text, JSON.stringify(validation), sources ? JSON.stringify(sources) : null);
    return id;
  }

  markPostStale(project: string, plan: string) {
    this.run('UPDATE post_plans SET stale=1 WHERE project_id=? AND id=?', project, plan);
  }

  readPostPlan(project: string, id: string) {
    const row = this.get('SELECT payload,dependencies,stale FROM post_plans WHERE project_id=? AND id=?', project, id);
    return row ? { plan: json<unknown>(row.payload), dependencies: json<unknown>(row.dependencies), stale: !!row.stale } : null;
  }

  latestPostDrafts(project: string, id?: string) {
    return this.all(`SELECT p.id, d.id AS revision_id, p.payload, d.platform, d.language, d.text, d.validation, d.created_at
      FROM post_plans p JOIN post_drafts d ON d.rowid=(SELECT max(rowid) FROM post_drafts WHERE project_id=p.project_id AND plan_id=p.id)
      WHERE p.project_id=? AND p.stale=0 AND (? IS NULL OR p.id=?) ORDER BY d.created_at DESC LIMIT 12`,
      project, id ?? null, id ?? null);
  }

  readVideoDraft(project: string, plan: string, draft: string) {
    return this.get(`SELECT text,language,verified_sources FROM post_drafts d WHERE project_id=? AND plan_id=? AND id=?
      AND NOT EXISTS (SELECT 1 FROM post_drafts newer WHERE newer.project_id=d.project_id AND newer.plan_id=d.plan_id
        AND newer.platform=d.platform AND newer.language=d.language AND newer.rowid>d.rowid)`, project, plan, draft);
  }

  videoAssets(project: string) {
    return this.all('SELECT manifest FROM video_assets WHERE project_id=? ORDER BY recorded_at DESC', project)
      .map((row) => JSON.parse(String(row.manifest)) as import('../video/types').MediaAsset);
  }

  saveVideoAsset(project: string, asset: import('../video/types').MediaAsset) {
    this.run(`INSERT INTO video_assets(project_id,id,recorded_at,expires_at,manifest) VALUES(?,?,?,?,?)
      ON CONFLICT(project_id,id) DO UPDATE SET expires_at=excluded.expires_at, manifest=excluded.manifest`,
    project, asset.id, asset.recordedAt, asset.expiresAt, JSON.stringify(asset));
  }

  deleteVideoAsset(project: string, id: string) {
    this.run('DELETE FROM video_assets WHERE project_id=? AND id=?', project, id);
  }

  linkVideoAsset(project: string, asset: string, event: string, relation: import('../video/types').MediaRelation) {
    this.run(`INSERT INTO video_event_links(project_id,asset_id,event_id,relation) VALUES(?,?,?,?)
      ON CONFLICT(project_id,asset_id,event_id) DO UPDATE SET relation=excluded.relation`, project, asset, event, relation);
  }

  videoLinks(project: string, asset: string) {
    return this.all('SELECT event_id,relation FROM video_event_links WHERE project_id=? AND asset_id=? ORDER BY rowid DESC', project, asset)
      .map((r) => ({ eventId: String(r.event_id), relation: r.relation as import('../video/types').MediaRelation }));
  }

  saveStoryboard(project: string, draft: string, preset: string, plan: import('../video/types').VideoPlan) {
    this.run(`INSERT INTO video_storyboards(project_id,id,draft_id,preset,plan,updated_at) VALUES(?,?,?,?,?,?)
      ON CONFLICT(project_id,draft_id,preset) DO UPDATE SET plan=excluded.plan, updated_at=excluded.updated_at`,
    project, plan.id, draft, preset, JSON.stringify(plan), now());
  }

  storyboard(project: string, draft: string, preset: string) {
    const row = this.get('SELECT plan FROM video_storyboards WHERE project_id=? AND draft_id=? AND preset=?', project, draft, preset);
    return row ? JSON.parse(String(row.plan)) as import('../video/types').VideoPlan : null;
  }

  startVideoRender(project: string, id: string, storyboard: string, fingerprint: string, kind: 'preview' | 'export') {
    this.run('INSERT INTO video_render_jobs VALUES(?,?,?,?,?,?,?,?)', project, id, storyboard, fingerprint, kind, 'running', now(), null);
  }

  finishVideoRender(project: string, id: string, state: 'done' | 'failed' | 'cancelled', error: string | null = null) {
    this.run("UPDATE video_render_jobs SET state=?,changed_at=?,error=? WHERE project_id=? AND id=? AND state='running'",
      state, now(), error, project, id);
  }

  recoverVideoRenders(project: string) {
    this.run("UPDATE video_render_jobs SET state='cancelled',changed_at=?,error='Chirp closed during the render' WHERE project_id=? AND state='running'",
      now(), project);
  }

  private readEvent(project: string, row: Row, aspects: Map<string, Aspect>): StoredEvent {
    const id = String(row.id);
    const eventAspects = this.all('SELECT aspect_id FROM event_aspects WHERE event_id=?', id).flatMap((item) => aspects.get(String(item.aspect_id)) ?? []);
    const claims = claimKinds.flatMap((kind) =>
      this.all('SELECT id,payload FROM ' + claimTables[kind] + ' WHERE project_id=? AND event_id=? ORDER BY rowid', project, id).map((item) => {
        const claim = this.effectiveClaim(project, kind, String(item.id), json<Claim>(item.payload))!;
        const evidenceSources = claim.evidence.flatMap((key): Evidence[] => {
          const source = this.get('SELECT * FROM evidence WHERE project_id=? AND id=?', project, key);
          if (!source) return [];
          return [{ id: key, source: source.source as Evidence['source'], ref: String(source.ref),
            ...(source.excerpt === null ? {} : { excerpt: String(source.excerpt) }) }];
        });
        return { ...claim, id: String(item.id), evidenceSources };
      }));
    return {
      id, commit: row.commit_hash === null ? null : String(row.commit_hash), title: String(row.title),
      occurredAt: String(row.occurred_at), analyzedAt: row.analyzed_at === null ? null : String(row.analyzed_at),
      insertedAt: String(row.inserted_at), aspects: eventAspects, claims,
      reflections: this.all('SELECT entry FROM conversations WHERE event_id=?', id).map((item) => json<DiaryEntry>(item.entry).answer).filter(Boolean),
      media: this.all('SELECT path,kind FROM event_media WHERE event_id=?', id)
        .map((item) => ({ file: String(item.path), kind: item.kind as 'recording' | 'screenshot' })),
    };
  }

  relations(project: string, from: string, depth = 2) {
    return this.all(`WITH RECURSIVE related(id, depth) AS (
      SELECT id,0 FROM development_events WHERE project_id=? AND id=?
      UNION SELECT r.target_id, related.depth+1 FROM event_relations r JOIN related ON related.id=r.event_id
      WHERE r.project_id=? AND related.depth<?
    ) SELECT DISTINCT r.* FROM event_relations r JOIN related ON r.event_id=related.id
      WHERE r.project_id=? AND related.depth<?`, project, from, project, Math.max(0, Math.min(8, depth)),
      project, Math.max(0, Math.min(8, depth)));
  }

  summary(project: string) {
    const row = this.get('SELECT id,root,scope,created_at FROM projects WHERE id=?', project);
    if (!row) return null;
    return { id: project, root: String(row.root), scope: String(row.scope), createdAt: String(row.created_at),
      status: this.state(project), aspects: this.aspects(project), events: this.events(project) };
  }

  approaches(project: string, aspectId?: string) {
    const replaced = new Set(this.all("SELECT target_id FROM event_relations WHERE project_id=? AND kind='replaces' AND status<>'rejected'", project)
      .map((row) => String(row.target_id)));
    return this.events(project, { aspectIds: aspectId ? [aspectId] : undefined }).flatMap((event) =>
      event.claims.filter((claim) => claim.kind === 'approach').map((claim) => ({
        eventId: event.id, occurredAt: event.occurredAt, commit: event.commit,
        current: !replaced.has(event.id) && claim.status !== 'rejected' &&
          claim.approach?.phase !== 'replaced' && claim.approach?.phase !== 'abandoned', claim,
      })));
  }

  experiments(project: string) {
    const events = this.events(project);
    const byId = new Map(events.map((event) => [event.id, event]));
    return events.flatMap((event) => event.claims.filter((claim) => claim.kind === 'experiment').map((claim) => {
      const metrics = new Set(this.all('SELECT id FROM metrics WHERE project_id=? AND experiment_id=?', project, claim.id).map((row) => row.id));
      const outcomes = new Set(this.all('SELECT id FROM outcomes WHERE project_id=? AND experiment_id=?', project, claim.id).map((row) => row.id));
      const rows = this.all("SELECT target_id FROM event_relations WHERE project_id=? AND event_id=? AND kind='results_in' AND status<>'rejected'",
        project, event.id);
      const results = [...new Set(rows.map((row) => String(row.target_id)))].flatMap((id) => byId.get(id)?.claims ?? []);
      return { eventId: event.id, experiment: claim, metrics: [...event.claims.filter((item) => metrics.has(item.id)),
        ...results.filter((item) => item.kind === 'metric')], outcomes: [...event.claims.filter((item) => outcomes.has(item.id)),
        ...results.filter((item) => item.kind === 'outcome')] };
    }));
  }

  confirmedOutcomes(project: string) {
    return this.events(project).flatMap((event) => event.claims.flatMap((claim) =>
      claim.kind === 'outcome' && (claim.status === 'confirmed' || claim.status === 'corrected') && claim.outcome ? [{ eventId: event.id, claim }] : []));
  }

  claimHistory(project: string, kind: ClaimKind, id: string) {
    const initial = this.get('SELECT payload FROM ' + claimTables[kind] + ' WHERE project_id=? AND id=?', project, id);
    return initial ? { original: json<Claim>(initial.payload), revisions: this.all(
      'SELECT conversation_id,payload,created_at FROM claim_revisions WHERE project_id=? AND claim_id=? ORDER BY created_at,rowid', project, id,
    ).map((row) => ({ conversationId: String(row.conversation_id), at: String(row.created_at), claim: json<Claim>(row.payload) })) } : null;
  }

  attachMedia(project: string, event: string, file: string, kind: 'screenshot' | 'recording') {
    this.run('INSERT OR IGNORE INTO event_media VALUES(?,?,?,?,?)', randomUUID(), project, event, file, kind);
  }
}
