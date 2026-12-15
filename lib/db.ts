import { Pool, types, type PoolClient } from "pg";
import { DEFAULT_SPACES } from "./spaces";

// bigint (OID 20) comes back as a string by default; our values (ms timestamps, seq) fit a double.
types.setTypeParser(20, (v) => Number(v));

declare global {
  var __tasksDbPool: Pool | undefined;
  var __tasksSchemaReady: Promise<void> | undefined;
}

function createPool() {
  const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set.");
  return new Pool({ connectionString, ssl: { rejectUnauthorized: false }, max: 5 });
}

function getPool(): Pool {
  if (!global.__tasksDbPool) global.__tasksDbPool = createPool();
  return global.__tasksDbPool;
}

/** A task's priorities as a JSON array, falling back to the legacy single column for rows that predate `priorities`. */
export const PRIORITIES_SQL = `COALESCE(priorities, CASE WHEN priority = 'none' THEN '[]'::jsonb ELSE jsonb_build_array(priority) END)`;

/** A task's checklist as a JSON array ([] for rows that never had one). */
export const SUBTASKS_SQL = `COALESCE(subtasks, '[]'::jsonb)`;

const SCHEMA = `
CREATE SEQUENCE IF NOT EXISTS sync_seq;

CREATE TABLE IF NOT EXISTS spaces (
  id text PRIMARY KEY,
  name text NOT NULL,
  color text NOT NULL,
  sort integer NOT NULL DEFAULT 0,
  note text NOT NULL DEFAULT '',
  updated_at bigint NOT NULL,
  deleted boolean NOT NULL DEFAULT false,
  seq bigint NOT NULL DEFAULT nextval('sync_seq')
);

CREATE TABLE IF NOT EXISTS tasks (
  id text PRIMARY KEY,
  space_id text NOT NULL,
  title text NOT NULL,
  priority text NOT NULL DEFAULT 'none',
  status text NOT NULL DEFAULT 'todo',
  done boolean NOT NULL DEFAULT false,
  done_at bigint,
  due_date text,
  note text NOT NULL DEFAULT '',
  labels jsonb NOT NULL DEFAULT '[]',
  repeat jsonb,
  repeat_count integer NOT NULL DEFAULT 0,
  sort integer NOT NULL DEFAULT 0,
  created_at bigint NOT NULL,
  updated_at bigint NOT NULL,
  deleted boolean NOT NULL DEFAULT false,
  seq bigint NOT NULL DEFAULT nextval('sync_seq')
);

-- several priorities per task. Nullable on purpose and never backfilled: rows written before this column existed
-- are read through PRIORITIES_SQL, and the old single \`priority\` column keeps being written for older app versions.
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS priorities jsonb;

-- the checklist inside a task. Nullable and never backfilled: a row that has none reads as [] (SUBTASKS_SQL), and a write
-- from an app version that does not send the field leaves the stored list as it is.
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS subtasks jsonb;

CREATE TABLE IF NOT EXISTS attachments (
  id text PRIMARY KEY,
  task_id text NOT NULL,
  mime text NOT NULL,
  size integer NOT NULL DEFAULT 0,
  data bytea,
  created_at bigint NOT NULL,
  updated_at bigint NOT NULL,
  deleted boolean NOT NULL DEFAULT false,
  seq bigint NOT NULL DEFAULT nextval('sync_seq')
);

-- a space's (or the dashboard's) notes; the old single spaces.note is carried over by the app as the first one and left untouched
CREATE TABLE IF NOT EXISTS notes (
  id text PRIMARY KEY,
  space_id text NOT NULL,
  text text NOT NULL DEFAULT '',
  created_at bigint NOT NULL,
  updated_at bigint NOT NULL,
  deleted boolean NOT NULL DEFAULT false,
  sort integer NOT NULL DEFAULT 0,
  seq bigint NOT NULL DEFAULT nextval('sync_seq')
);
ALTER TABLE notes ADD COLUMN IF NOT EXISTS sort integer NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_at bigint NOT NULL,
  seq bigint NOT NULL DEFAULT nextval('sync_seq')
);

CREATE TABLE IF NOT EXISTS agent_pending (
  id text PRIMARY KEY,
  created_at bigint NOT NULL,
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending'
);

-- the agent's past conversations, so they show on every device. "updated" decides which copy wins; a deleted
-- conversation stays as a tombstone (deleted = true, "updated" = when it was deleted) so an old copy cannot bring it back.
CREATE TABLE IF NOT EXISTS agent_chats (
  id text PRIMARY KEY,
  started bigint NOT NULL,
  updated bigint NOT NULL,
  messages jsonb NOT NULL DEFAULT '[]',
  deleted boolean NOT NULL DEFAULT false
);

-- what each paid AI call cost (as reported by OpenRouter), so the weekly report can say what the money went on
CREATE TABLE IF NOT EXISTS ai_usage (
  id bigserial PRIMARY KEY,
  ts bigint NOT NULL,
  feature text NOT NULL,
  model text NOT NULL,
  cost double precision NOT NULL DEFAULT 0,
  prompt_tokens integer NOT NULL DEFAULT 0,
  completion_tokens integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ai_usage_ts_idx ON ai_usage (ts);

CREATE TABLE IF NOT EXISTS kv (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_at bigint NOT NULL
);

CREATE TABLE IF NOT EXISTS rate_limits (
  key text NOT NULL,
  window_start bigint NOT NULL,
  count integer NOT NULL DEFAULT 0,
  PRIMARY KEY (key, window_start)
);

CREATE INDEX IF NOT EXISTS spaces_seq_idx ON spaces (seq);
CREATE INDEX IF NOT EXISTS tasks_seq_idx ON tasks (seq);
CREATE INDEX IF NOT EXISTS tasks_space_idx ON tasks (space_id);
-- the file name of a document attached to a note (photos have none); optional so older apps keep working
ALTER TABLE attachments ADD COLUMN IF NOT EXISTS name text;

CREATE INDEX IF NOT EXISTS attachments_seq_idx ON attachments (seq);
CREATE INDEX IF NOT EXISTS attachments_task_idx ON attachments (task_id);
CREATE INDEX IF NOT EXISTS notes_seq_idx ON notes (seq);
CREATE INDEX IF NOT EXISTS settings_seq_idx ON settings (seq);
`;

async function init(): Promise<void> {
  const pool = getPool();
  await pool.query(SCHEMA);
  // First run only: seed the starting spaces (table empty, including soft-deleted rows).
  const { rows } = await pool.query<{ c: number }>("SELECT count(*)::int AS c FROM spaces");
  if (rows[0].c === 0) {
    const now = Date.now();
    for (const s of DEFAULT_SPACES) {
      await pool.query(
        `INSERT INTO spaces (id, name, color, sort, note, updated_at) VALUES ($1,$2,$3,$4,'',$5) ON CONFLICT (id) DO NOTHING`,
        [s.id, s.name, s.color, s.sort, now],
      );
    }
  }
}

export function ensureSchema(): Promise<void> {
  if (!global.__tasksSchemaReady) {
    global.__tasksSchemaReady = init().catch((e) => {
      global.__tasksSchemaReady = undefined; // retry next request
      throw e;
    });
  }
  return global.__tasksSchemaReady;
}

export async function query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]> {
  await ensureSchema();
  const result = await getPool().query(text, params);
  return result.rows as T[];
}

export async function transaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  await ensureSchema();
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}
