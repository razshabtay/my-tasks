import type { PoolClient } from "pg";
import { PRIORITIES_SQL, SUBTASKS_SQL, query, transaction } from "./db";
import { sanitizeAttachment, sanitizeNote, sanitizeSetting, sanitizeSpace, sanitizeTask, type IncomingTask } from "./validate";
import type { Attachment, Note, Setting, Space, SyncPayload, Task } from "./types";

const MAX_BATCH = 2000;

/** Last-write-wins upserts. A row is only overwritten by an incoming row that is at least as new. */
export async function applyChanges(payload: SyncPayload): Promise<void> {
  const spaces = (payload.spaces ?? []).slice(0, MAX_BATCH).map(sanitizeSpace).filter((x): x is Space => !!x);
  const tasks = (payload.tasks ?? []).slice(0, MAX_BATCH).map(sanitizeTask).filter((x): x is IncomingTask => !!x);
  const attachments = (payload.attachments ?? [])
    .slice(0, MAX_BATCH)
    .map(sanitizeAttachment)
    .filter((x): x is Attachment => !!x);
  const notes = (payload.notes ?? []).slice(0, MAX_BATCH).map(sanitizeNote).filter((x): x is Note => !!x);
  const settings = (payload.settings ?? []).slice(0, MAX_BATCH).map(sanitizeSetting).filter((x): x is Setting => !!x);
  if (!spaces.length && !tasks.length && !attachments.length && !notes.length && !settings.length) return;

  await transaction(async (c: PoolClient) => {
    for (const s of spaces) {
      await c.query(
        `INSERT INTO spaces (id, name, color, sort, note, updated_at, deleted)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, color=EXCLUDED.color, sort=EXCLUDED.sort,
           note=EXCLUDED.note, updated_at=EXCLUDED.updated_at, deleted=EXCLUDED.deleted, seq=nextval('sync_seq')
         WHERE spaces.updated_at <= EXCLUDED.updated_at`,
        [s.id, s.name, s.color, s.sort, s.note, s.updated_at, s.deleted],
      );
    }
    for (const t of tasks) {
      await c.query(
        `INSERT INTO tasks (id, space_id, title, priority, status, done, done_at, due_date, note, labels, repeat,
           repeat_count, sort, created_at, updated_at, deleted, priorities, subtasks)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12,$13,$14,$15,$16,$17::jsonb,$18::jsonb)
         ON CONFLICT (id) DO UPDATE SET space_id=EXCLUDED.space_id, title=EXCLUDED.title, priority=EXCLUDED.priority,
           priorities=EXCLUDED.priorities, subtasks=COALESCE(EXCLUDED.subtasks, tasks.subtasks), status=EXCLUDED.status, done=EXCLUDED.done, done_at=EXCLUDED.done_at, due_date=EXCLUDED.due_date,
           note=EXCLUDED.note, labels=EXCLUDED.labels, repeat=EXCLUDED.repeat, repeat_count=EXCLUDED.repeat_count,
           sort=EXCLUDED.sort, updated_at=EXCLUDED.updated_at, deleted=EXCLUDED.deleted, seq=nextval('sync_seq')
         WHERE tasks.updated_at <= EXCLUDED.updated_at`,
        [
          t.id,
          t.space_id,
          t.title,
          t.priority,
          t.status,
          t.done,
          t.done_at,
          t.due_date,
          t.note,
          JSON.stringify(t.labels),
          t.repeat ? JSON.stringify(t.repeat) : null,
          t.repeat_count,
          t.sort,
          t.created_at,
          t.updated_at,
          t.deleted,
          JSON.stringify(t.priorities),
          t.subtasks ? JSON.stringify(t.subtasks) : null,
        ],
      );
    }
    for (const a of attachments) {
      await c.query(
        `INSERT INTO attachments (id, task_id, mime, size, created_at, updated_at, deleted, name)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (id) DO UPDATE SET task_id=EXCLUDED.task_id, mime=EXCLUDED.mime, name=COALESCE(EXCLUDED.name, attachments.name),
           size=CASE WHEN EXCLUDED.size > 0 THEN EXCLUDED.size ELSE attachments.size END,
           updated_at=EXCLUDED.updated_at, deleted=EXCLUDED.deleted,
           data=CASE WHEN EXCLUDED.deleted THEN NULL ELSE attachments.data END, seq=nextval('sync_seq')
         WHERE attachments.updated_at <= EXCLUDED.updated_at`,
        [a.id, a.task_id, a.mime, a.size, a.created_at, a.updated_at, a.deleted, a.name ?? null],
      );
    }
    for (const n of notes) {
      await c.query(
        `INSERT INTO notes (id, space_id, text, created_at, updated_at, deleted, sort)
         VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7::int,0))
         ON CONFLICT (id) DO UPDATE SET space_id=EXCLUDED.space_id, text=EXCLUDED.text, updated_at=EXCLUDED.updated_at,
           deleted=EXCLUDED.deleted, sort=COALESCE($7::int, notes.sort), seq=nextval('sync_seq')
         WHERE notes.updated_at <= EXCLUDED.updated_at`,
        [n.id, n.space_id, n.text, n.created_at, n.updated_at, n.deleted, n.sort ?? null],
      );
    }
    for (const s of settings) {
      await c.query(
        `INSERT INTO settings (key, value, updated_at) VALUES ($1,$2::jsonb,$3)
         ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=EXCLUDED.updated_at, seq=nextval('sync_seq')
         WHERE settings.updated_at <= EXCLUDED.updated_at`,
        [s.key, JSON.stringify(s.value), s.updated_at],
      );
    }
  });
}

export interface PullResult extends Required<SyncPayload> {
  cursor: number;
}

/** Everything that changed after `since` (tombstones included). */
export async function pullChanges(since: number): Promise<PullResult> {
  const [spaces, tasks, attachments, notes, settings] = await Promise.all([
    query<Space & { seq: number }>(
      "SELECT id,name,color,sort,note,updated_at,deleted,seq FROM spaces WHERE seq > $1 ORDER BY seq",
      [since],
    ),
    query<Task & { seq: number }>(
      `SELECT id,space_id,title,priority,${PRIORITIES_SQL} AS priorities,${SUBTASKS_SQL} AS subtasks,status,done,done_at,due_date,note,labels,repeat,repeat_count,sort,
              created_at,updated_at,deleted,seq FROM tasks WHERE seq > $1 ORDER BY seq`,
      [since],
    ),
    query<Attachment & { seq: number }>(
      "SELECT id,task_id,mime,name,size,created_at,updated_at,deleted,seq FROM attachments WHERE seq > $1 ORDER BY seq",
      [since],
    ),
    query<Note & { seq: number }>(
      "SELECT id,space_id,text,created_at,updated_at,deleted,sort,seq FROM notes WHERE seq > $1 ORDER BY seq",
      [since],
    ),
    query<Setting & { seq: number }>("SELECT key,value,updated_at,seq FROM settings WHERE seq > $1 ORDER BY seq", [
      since,
    ]),
  ]);
  let cursor = since;
  for (const rows of [spaces, tasks, attachments, notes, settings]) {
    for (const r of rows) if (r.seq > cursor) cursor = r.seq;
  }
  const strip = <T extends { seq: number }>(rows: T[]) =>
    rows.map((r) => {
      const { seq, ...rest } = r;
      void seq;
      return rest;
    });
  return {
    cursor,
    spaces: strip(spaces) as Space[],
    tasks: strip(tasks) as Task[],
    attachments: strip(attachments) as Attachment[],
    notes: strip(notes) as Note[],
    settings: strip(settings) as Setting[],
  };
}
