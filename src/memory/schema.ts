import type { DatabaseSync } from 'node:sqlite';
import { claimKinds } from './types';

export const claimTables = {
  approach: 'approaches', experiment: 'experiments', outcome: 'outcomes', metric: 'metrics', learning: 'learnings',
} as const;

const eventKey = 'FOREIGN KEY (project_id, event_id) REFERENCES development_events(project_id, id) ON DELETE CASCADE';

const migrations = [`
  CREATE TABLE projects (
    id TEXT PRIMARY KEY, root TEXT NOT NULL, scope TEXT NOT NULL, created_at TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
    baseline TEXT, frontier TEXT, indexed INTEGER NOT NULL DEFAULT 0,
    issue TEXT, UNIQUE (root, scope)
  );
  CREATE TABLE commits (
    id INTEGER PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id),
    hash TEXT NOT NULL, metadata TEXT, observed_at TEXT NOT NULL, analyzed_at TEXT,
    state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','complete','failed')),
    attempts INTEGER NOT NULL DEFAULT 0, retry_at INTEGER NOT NULL DEFAULT 0,
    issue TEXT, UNIQUE (project_id, hash)
  );
  CREATE INDEX commit_queue ON commits(project_id, state, retry_at, id);
  CREATE TABLE aspects (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id),
    key TEXT NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL,
    UNIQUE(project_id, key), UNIQUE(project_id, id)
  );
  CREATE TABLE aspect_files (
    id INTEGER PRIMARY KEY, project_id TEXT NOT NULL, aspect_id TEXT NOT NULL, path TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1, UNIQUE(aspect_id, path),
    FOREIGN KEY (project_id, aspect_id) REFERENCES aspects(project_id, id)
  );
  CREATE INDEX aspect_path ON aspect_files(project_id, path, active);
  CREATE TABLE development_events (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id),
    commit_hash TEXT, origin TEXT NOT NULL CHECK(origin IN ('commit','conversation','media')),
    title TEXT NOT NULL, occurred_at TEXT NOT NULL, analyzed_at TEXT, inserted_at TEXT NOT NULL,
    UNIQUE(project_id, id),
    FOREIGN KEY (project_id, commit_hash) REFERENCES commits(project_id, hash)
  );
  CREATE INDEX event_time ON development_events(project_id, occurred_at, id);
  CREATE TABLE event_aspects (
    id INTEGER PRIMARY KEY, project_id TEXT NOT NULL, event_id TEXT NOT NULL, aspect_id TEXT NOT NULL,
    UNIQUE(event_id, aspect_id), ${eventKey},
    FOREIGN KEY (project_id, aspect_id) REFERENCES aspects(project_id, id)
  );
  CREATE INDEX aspect_events ON event_aspects(project_id, aspect_id, event_id);
  ${claimKinds.map((kind) => `
    CREATE TABLE ${claimTables[kind]} (
      id TEXT PRIMARY KEY, project_id TEXT NOT NULL, event_id TEXT NOT NULL,
      payload TEXT NOT NULL,
      ${kind === 'experiment' ? 'approach_id TEXT,' : ''}
      ${kind === 'outcome' || kind === 'metric' ? 'experiment_id TEXT,' : ''}
      ${kind === 'metric' ? 'outcome_id TEXT,' : ''}
      UNIQUE(project_id, id), ${eventKey}
      ${kind === 'experiment' ? ', FOREIGN KEY(project_id, approach_id) REFERENCES approaches(project_id, id)' : ''}
      ${kind === 'outcome' || kind === 'metric' ? ', FOREIGN KEY(project_id, experiment_id) REFERENCES experiments(project_id, id)' : ''}
      ${kind === 'metric' ? ', FOREIGN KEY(project_id, outcome_id) REFERENCES outcomes(project_id, id)' : ''}
    );
    CREATE INDEX ${claimTables[kind]}_event ON ${claimTables[kind]}(project_id, event_id);
  `).join('')}
  CREATE TABLE conversations (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), event_id TEXT,
    question_id TEXT, entry TEXT NOT NULL, occurred_at TEXT NOT NULL, analyzed_at TEXT,
    attempts INTEGER NOT NULL DEFAULT 0, retry_at INTEGER NOT NULL DEFAULT 0, issue TEXT,
    UNIQUE(project_id, id), ${eventKey}
  );
  CREATE INDEX conversation_time ON conversations(project_id, occurred_at, id);
  CREATE TABLE event_relations (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL, event_id TEXT NOT NULL, target_id TEXT NOT NULL,
    kind TEXT NOT NULL, confidence TEXT NOT NULL, status TEXT NOT NULL, evidence TEXT NOT NULL,
    CHECK(event_id <> target_id), UNIQUE(event_id, target_id, kind), ${eventKey},
    FOREIGN KEY(project_id, target_id) REFERENCES development_events(project_id, id) ON DELETE CASCADE
  );
  CREATE INDEX relation_target ON event_relations(project_id, target_id);
  CREATE TABLE event_media (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL, event_id TEXT NOT NULL, path TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('screenshot','recording')), UNIQUE(event_id, path), ${eventKey}
  );
  CREATE TABLE evidence (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL, event_id TEXT NOT NULL, source TEXT NOT NULL,
    ref TEXT NOT NULL, excerpt TEXT, ${eventKey}
  );
  CREATE INDEX evidence_event ON evidence(project_id, event_id);
  CREATE TABLE questions (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL, event_id TEXT NOT NULL, fingerprint TEXT NOT NULL,
    text TEXT NOT NULL, score INTEGER NOT NULL, claim_kind TEXT, claim_id TEXT,
    state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','shown','answered','skipped','expired')),
    created_at TEXT NOT NULL, shown_at TEXT, closed_at TEXT, UNIQUE(project_id, fingerprint), ${eventKey}
  );
  CREATE INDEX question_queue ON questions(project_id, state, score, created_at);
  CREATE TABLE claim_revisions (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL, event_id TEXT NOT NULL, claim_id TEXT NOT NULL,
    claim_kind TEXT NOT NULL, conversation_id TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL,
    ${eventKey}, FOREIGN KEY(project_id, conversation_id) REFERENCES conversations(project_id, id) ON DELETE CASCADE
  );
  CREATE INDEX revisions_claim ON claim_revisions(project_id, claim_id, created_at);
  CREATE TABLE diary_imports (
    id INTEGER PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), source TEXT NOT NULL,
    UNIQUE(project_id, source)
  );
  CREATE TABLE forgotten_entries (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id)
  );
`, `
  CREATE TABLE story_candidates (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id),
    category TEXT NOT NULL, scope TEXT NOT NULL, score REAL NOT NULL, fingerprint TEXT NOT NULL,
    UNIQUE(project_id, id)
  );
  CREATE TABLE story_events (
    id INTEGER PRIMARY KEY, project_id TEXT NOT NULL, story_id TEXT NOT NULL, event_id TEXT NOT NULL,
    UNIQUE(story_id, event_id),
    FOREIGN KEY(project_id, story_id) REFERENCES story_candidates(project_id, id) ON DELETE CASCADE,
    FOREIGN KEY(project_id, event_id) REFERENCES development_events(project_id, id) ON DELETE CASCADE
  );
  CREATE TABLE post_plans (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL, story_id TEXT NOT NULL, created_at TEXT NOT NULL,
    version TEXT NOT NULL, payload TEXT NOT NULL, dependencies TEXT NOT NULL, stale INTEGER NOT NULL DEFAULT 0,
    UNIQUE(project_id, id),
    FOREIGN KEY(project_id, story_id) REFERENCES story_candidates(project_id, id) ON DELETE CASCADE
  );
  CREATE TABLE post_drafts (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL, plan_id TEXT NOT NULL, created_at TEXT NOT NULL,
    platform TEXT NOT NULL, language TEXT NOT NULL, text TEXT NOT NULL, validation TEXT NOT NULL,
    FOREIGN KEY(project_id, plan_id) REFERENCES post_plans(project_id, id) ON DELETE CASCADE
  );
  CREATE INDEX plans_project ON post_plans(project_id, stale);
  CREATE INDEX drafts_plan ON post_drafts(project_id, plan_id, created_at);
  CREATE TABLE post_aspect_rollups (
    project_id TEXT NOT NULL, aspect_id TEXT NOT NULL, revision TEXT NOT NULL, event_ids TEXT NOT NULL,
    PRIMARY KEY(project_id, aspect_id),
    FOREIGN KEY(project_id, aspect_id) REFERENCES aspects(project_id, id) ON DELETE CASCADE
  );
`, `
  ALTER TABLE post_drafts ADD COLUMN verified_sources TEXT;
  CREATE TABLE video_assets (
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    id TEXT NOT NULL, recorded_at TEXT NOT NULL, expires_at TEXT, manifest TEXT NOT NULL,
    PRIMARY KEY(project_id,id)
  );
  CREATE INDEX video_assets_recent ON video_assets(project_id,recorded_at DESC);
  CREATE TABLE video_event_links (
    project_id TEXT NOT NULL, asset_id TEXT NOT NULL, event_id TEXT NOT NULL,
    relation TEXT NOT NULL CHECK(relation IN ('illustration','proof','later_demo')),
    PRIMARY KEY(project_id,asset_id,event_id),
    FOREIGN KEY(project_id,asset_id) REFERENCES video_assets(project_id,id) ON DELETE CASCADE,
    FOREIGN KEY(project_id,event_id) REFERENCES development_events(project_id,id) ON DELETE CASCADE
  );
  CREATE TABLE video_storyboards (
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    id TEXT NOT NULL, draft_id TEXT NOT NULL REFERENCES post_drafts(id) ON DELETE CASCADE,
    preset TEXT NOT NULL, plan TEXT NOT NULL, updated_at TEXT NOT NULL,
    PRIMARY KEY(project_id,id), UNIQUE(project_id,draft_id,preset)
  );
`, `
  CREATE TABLE video_render_jobs (
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    id TEXT NOT NULL, storyboard_id TEXT NOT NULL, fingerprint TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('preview','export')),
    state TEXT NOT NULL CHECK(state IN ('running','done','failed','cancelled')),
    changed_at TEXT NOT NULL, error TEXT,
    PRIMARY KEY(project_id,id),
    FOREIGN KEY(project_id,storyboard_id) REFERENCES video_storyboards(project_id,id) ON DELETE CASCADE
  );
`];

export function migrate(db: DatabaseSync) {
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=2500; PRAGMA journal_mode=WAL; PRAGMA secure_delete=ON;');
  db.exec('BEGIN IMMEDIATE');
  try {
    const version = Number(db.prepare('PRAGMA user_version').get()?.user_version);
    if (!Number.isInteger(version) || version > migrations.length) throw new Error('Unsupported Chirp memory database version');
    for (const [index, migration] of migrations.entries()) {
      if (index >= version) db.exec(migration);
    }
    db.exec(`PRAGMA user_version=${migrations.length}; COMMIT`);
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
