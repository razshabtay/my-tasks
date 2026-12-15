import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { addDays, isDateStr } from "../dates";
import { PRIORITIES_SQL, SUBTASKS_SQL, query, transaction } from "../db";
import {
  MANUAL_BASE,
  findPriority,
  legacyPriority,
  makePriorityOrder,
  normalizePriorities,
  resolvePriorities,
  type PriorityOrder,
} from "../priority";
import { advanceRecurring, followDueChange, normalizeRepeat, withoutAnchor } from "../recurrence";
import type { Note, Priority, Repeat, Space, Status, Task } from "../types";
import { MAX_SUBTASKS, MAX_SUBTASK_TITLE } from "../subtasks";

export interface TaskFilter {
  ids?: string[];
  space_ids?: string[];
  status?: "open" | "done" | "all";
  /** priority ids: the task has at least one of them ("none" = the task has no priority) */
  priorities?: string[];
  /** priority ids: the task has all of them */
  priorities_all?: string[];
  due_before?: string;
  due_after?: string;
  due_on?: string;
  has_due?: boolean;
  text?: string;
  repeating?: boolean;
  label?: string;
}

export interface TaskPatch {
  title?: string;
  /** replaces the task's priorities */
  priorities?: Priority[];
  add_priorities?: Priority[];
  remove_priorities?: Priority[];
  /** null clears the date */
  due_date?: string | null;
  done?: boolean;
  note?: string;
  space_id?: string;
  repeat?: Repeat | null;
  labels?: string[];
}

const COLS = `id,space_id,title,priority,${PRIORITIES_SQL} AS priorities,${SUBTASKS_SQL} AS subtasks,status,done,done_at,due_date,note,labels,repeat,repeat_count,sort,created_at,updated_at,deleted`;

/** The user's priority definitions (built-ins + their own), from the synced `priorities` setting. */
/** The notes the agent may search: those of the selected spaces, and the dashboard's own notes (all newest first, capped). */
export async function loadNotesInScope(spaceIds: string[], withDashboard: boolean): Promise<Note[]> {
  const ids = withDashboard ? [...spaceIds, "dashboard", "thoughts", "thoughts-page"] : spaceIds;
  if (!ids.length) return [];
  const rows = await query<Note>(
    "SELECT id,space_id,text,created_at,updated_at,deleted FROM notes WHERE deleted=false AND space_id = ANY($1) ORDER BY updated_at DESC LIMIT 1000",
    [ids],
  );
  return rows;
}

export async function loadPriorityOrder(): Promise<PriorityOrder> {
  const rows = await query<{ value: unknown }>("SELECT value FROM settings WHERE key = 'priorities'");
  return makePriorityOrder(resolvePriorities(rows[0]?.value));
}

/** Spaces a request may touch. `scopeIds` empty/undefined = all active spaces. */
export async function loadScopeSpaces(scopeIds: string[] | undefined): Promise<Space[]> {
  const all = await query<Space>(
    "SELECT id,name,color,sort,note,updated_at,deleted FROM spaces WHERE deleted = false ORDER BY sort",
  );
  if (!scopeIds || !scopeIds.length) return all;
  const set = new Set(scopeIds);
  return all.filter((s) => set.has(s.id));
}

/** The server enforces the user's scope no matter what the model asks for. */
export async function loadTasks(
  spaceIds: string[],
  filter: TaskFilter,
  today: string,
  limit = 500,
  order: PriorityOrder = makePriorityOrder(),
): Promise<Task[]> {
  if (!spaceIds.length) return [];
  const conds: string[] = ["deleted = false"];
  const params: unknown[] = [];
  const p = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };
  const wanted = filter.space_ids?.length ? spaceIds.filter((id) => filter.space_ids!.includes(id)) : spaceIds;
  conds.push(`space_id = ANY(${p(wanted)})`);
  if (filter.ids?.length) conds.push(`id = ANY(${p(filter.ids.slice(0, 500))})`);
  const status = filter.status ?? "open";
  if (status === "open") conds.push("done = false");
  if (status === "done") conds.push("done = true");
  if (filter.priorities?.length) {
    const none = filter.priorities.includes("none");
    const ids = filter.priorities.filter((x) => x !== "none");
    const parts: string[] = [];
    if (none) parts.push(`${PRIORITIES_SQL} = '[]'::jsonb`);
    if (ids.length) parts.push(`${PRIORITIES_SQL} ?| ${p(ids)}::text[]`);
    conds.push(`(${parts.join(" OR ")})`);
  }
  if (filter.priorities_all?.length) conds.push(`${PRIORITIES_SQL} @> ${p(JSON.stringify(filter.priorities_all))}::jsonb`);
  if (isDateStr(filter.due_before)) conds.push(`due_date IS NOT NULL AND due_date < ${p(filter.due_before)}`);
  if (isDateStr(filter.due_after)) conds.push(`due_date IS NOT NULL AND due_date > ${p(filter.due_after)}`);
  if (isDateStr(filter.due_on)) conds.push(`due_date = ${p(filter.due_on)}`);
  if (filter.has_due === true) conds.push("due_date IS NOT NULL");
  if (filter.has_due === false) conds.push("due_date IS NULL");
  if (filter.repeating === true) conds.push("repeat IS NOT NULL");
  if (filter.repeating === false) conds.push("repeat IS NULL");
  if (filter.text) {
    const like = `%${filter.text.replace(/[%_\\]/g, "\\$&")}%`;
    const ph = p(like);
    conds.push(`(title ILIKE ${ph} OR note ILIKE ${ph})`);
  }
  if (filter.label) conds.push(`labels @> ${p(JSON.stringify([filter.label]))}::jsonb`);

  const rows = await query<Task>(`SELECT ${COLS} FROM tasks WHERE ${conds.join(" AND ")} LIMIT 2000`, params);
  return rows.sort(order.compareTasks).slice(0, limit);
}

export interface TaskView {
  id: string;
  space: string;
  title: string;
  /** priority names, e.g. ["אדום", "כשבארץ יתעוררו"]; empty = none */
  priorities: string[];
  done: boolean;
  due_date: string | null;
  repeat: Repeat | null;
  note?: string;
  /** the checklist inside the task (only when it has one) */
  subtasks?: { title: string; done: boolean }[];
  labels?: string[];
  /** true = the user placed it by hand in its day column (otherwise it sits where the traffic light puts it) */
  hand_placed?: boolean;
}

export function toView(t: Task, spaceName: Map<string, string>, order: PriorityOrder = makePriorityOrder()): TaskView {
  return {
    id: t.id,
    space: spaceName.get(t.space_id) ?? "?",
    title: t.title,
    priorities: t.priorities.map((id) => order.byId.get(id)?.name ?? id),
    done: t.done,
    due_date: t.due_date,
    repeat: t.repeat,
    ...(t.note ? { note: t.note.slice(0, 200) } : {}),
    ...(t.subtasks?.length ? { subtasks: t.subtasks.slice(0, 30).map((s) => ({ title: s.title, done: s.done })) } : {}),
    ...(t.labels.length ? { labels: t.labels } : {}),
    ...(t.sort >= MANUAL_BASE ? { hand_placed: true } : {}),
  };
}

/** Priority ids from what the model wrote: ids or names, a list or a single value. Unknown ones are dropped. */
export function cleanPriorityRefs(raw: unknown, order: PriorityOrder): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : [];
  const out: string[] = [];
  for (const r of list) {
    if (typeof r === "string" && ["none", "ללא", "בלי"].includes(r.trim().toLowerCase())) continue;
    const d = findPriority(r, order.defs);
    if (d && !out.includes(d.id)) out.push(d.id);
  }
  return out;
}

export function cleanPatch(raw: unknown, order: PriorityOrder = makePriorityOrder()): TaskPatch {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: TaskPatch = {};
  if (typeof o.title === "string" && o.title.trim()) out.title = o.title.trim().slice(0, 500);
  // `priority` (a single value) is the old spelling of `priorities`
  if (o.priorities !== undefined || o.priority !== undefined) out.priorities = cleanPriorityRefs(o.priorities ?? o.priority, order);
  if (Array.isArray(o.add_priorities)) out.add_priorities = cleanPriorityRefs(o.add_priorities, order);
  if (Array.isArray(o.remove_priorities)) out.remove_priorities = cleanPriorityRefs(o.remove_priorities, order);
  if (o.due_date === null) out.due_date = null;
  else if (isDateStr(o.due_date)) out.due_date = o.due_date;
  if (typeof o.done === "boolean") out.done = o.done;
  if (typeof o.note === "string") out.note = o.note.slice(0, 20_000);
  if (typeof o.space_id === "string") out.space_id = o.space_id;
  if (o.repeat === null) out.repeat = null;
  else if (o.repeat && typeof o.repeat === "object") {
    const r = normalizeRepeat(o.repeat);
    if (r) out.repeat = r;
  }
  if (Array.isArray(o.labels)) out.labels = o.labels.filter((l): l is string => typeof l === "string").map((l) => l.slice(0, 30)).slice(0, 20);
  return out;
}

/** Applies a patch to rows, writing through the same sync sequence the apps use (so devices pick it up). */
export async function updateTasks(ids: string[], patch: TaskPatch, today: string): Promise<{ updated: number; advanced: number }> {
  if (!ids.length) return { updated: 0, advanced: 0 };
  return transaction(async (c: PoolClient) => {
    const { rows } = await c.query<Task>(`SELECT ${COLS} FROM tasks WHERE id = ANY($1) AND deleted = false FOR UPDATE`, [ids]);
    let updated = 0;
    let advanced = 0;
    for (const t of rows) {
      const next: Task = { ...t };
      if (patch.title !== undefined) next.title = patch.title;
      if (patch.priorities !== undefined) next.priorities = normalizePriorities(patch.priorities);
      if (patch.add_priorities?.length) next.priorities = normalizePriorities([...next.priorities, ...patch.add_priorities]);
      if (patch.remove_priorities?.length) next.priorities = next.priorities.filter((p) => !patch.remove_priorities!.includes(p));
      if (patch.note !== undefined) next.note = patch.note;
      if (patch.labels !== undefined) next.labels = patch.labels;
      if (patch.space_id !== undefined) next.space_id = patch.space_id;
      if (patch.repeat !== undefined) next.repeat = patch.repeat;
      if (patch.due_date !== undefined) {
        next.due_date = patch.due_date;
        if (patch.due_date === null && patch.repeat === undefined) next.repeat = null;
        // a "same date every month" rule follows the new date, as it does when you drag the card in the app
        else if (patch.due_date && patch.repeat === undefined && next.repeat && t.due_date) {
          next.repeat = followDueChange(next.repeat, t.due_date, patch.due_date);
        }
      }
      // a date chosen by hand starts a new rhythm (the carried-over marker goes)
      if (next.repeat?.anchor && next.due_date !== t.due_date) next.repeat = withoutAnchor(next.repeat);
      if (next.repeat && !next.due_date) next.due_date = today;
      if (patch.done === true && !t.done) {
        if (next.repeat) {
          const adv = advanceRecurring(next.due_date, next.repeat, next.repeat_count, today);
          if (!adv.finished) {
            next.due_date = adv.due_date;
            next.repeat = adv.repeat;
            next.repeat_count = adv.repeat_count;
            next.status = "todo";
            advanced++;
          } else {
            next.done = true;
            next.done_at = Date.now();
            next.repeat_count = adv.repeat_count;
          }
        } else {
          next.done = true;
          next.done_at = Date.now();
        }
      } else if (patch.done === false && t.done) {
        next.done = false;
        next.done_at = null;
      }
      const updatedAt = Math.max(Date.now(), Number(t.updated_at) + 1);
      // a new day or new priorities mean the old hand-placed position no longer applies
      const samePrios = next.priorities.length === t.priorities.length && next.priorities.every((p) => t.priorities.includes(p));
      const sort = (next.due_date !== t.due_date || !samePrios) && t.sort >= MANUAL_BASE ? 0 : t.sort;
      await c.query(
        `UPDATE tasks SET space_id=$2, title=$3, priority=$4, status=$5, done=$6, done_at=$7, due_date=$8, note=$9,
           labels=$10::jsonb, repeat=$11::jsonb, repeat_count=$12, updated_at=$13, sort=$14, priorities=$15::jsonb,
           seq=nextval('sync_seq') WHERE id=$1`,
        [
          t.id,
          next.space_id,
          next.title,
          legacyPriority(next.priorities),
          next.status,
          next.done,
          next.done_at,
          next.due_date,
          next.note,
          JSON.stringify(next.labels),
          next.repeat ? JSON.stringify(next.repeat) : null,
          next.repeat_count,
          updatedAt,
          sort,
          JSON.stringify(next.priorities),
        ],
      );
      updated++;
    }
    return { updated, advanced };
  });
}

/**
 * Re-orders tasks inside their day columns, through the same sync sequence as every other change.
 * - "by_priority": forget the hand-made position, the traffic light decides again (sort = 0)
 * - "custom": `ids` is the wanted order, first = top (sort = MANUAL_BASE + position)
 */
export async function arrangeTasks(ids: string[], mode: "by_priority" | "custom"): Promise<number> {
  if (!ids.length) return 0;
  return transaction(async (c: PoolClient) => {
    const { rows } = await c.query<{ id: string; sort: number; updated_at: number }>(
      "SELECT id, sort, updated_at FROM tasks WHERE id = ANY($1) AND deleted = false FOR UPDATE",
      [ids],
    );
    const byId = new Map(rows.map((r) => [r.id, r]));
    let changed = 0;
    for (const [i, id] of ids.entries()) {
      const row = byId.get(id);
      if (!row) continue;
      const sort = mode === "custom" ? MANUAL_BASE + i : 0;
      if (Number(row.sort) === sort) continue;
      await c.query("UPDATE tasks SET sort=$2, updated_at=$3, seq=nextval('sync_seq') WHERE id=$1", [id, sort, Math.max(Date.now(), Number(row.updated_at) + 1)]);
      changed++;
    }
    return changed;
  });
}

export async function deleteTasks(ids: string[]): Promise<number> {
  if (!ids.length) return 0;
  return transaction(async (c: PoolClient) => {
    const now = Date.now();
    const r = await c.query(
      `UPDATE tasks SET deleted = true, updated_at = GREATEST($2::bigint, updated_at + 1), seq = nextval('sync_seq')
       WHERE id = ANY($1) AND deleted = false`,
      [ids, now],
    );
    await c.query(
      `UPDATE attachments SET deleted = true, data = NULL, updated_at = GREATEST($2::bigint, updated_at + 1), seq = nextval('sync_seq')
       WHERE task_id = ANY($1) AND deleted = false`,
      [ids, now],
    );
    return r.rowCount ?? 0;
  });
}

export interface NewTaskInput {
  space_id: string;
  title: string;
  priorities: Priority[];
  status: Status;
  due_date: string | null;
  note: string;
  /** titles of the checklist lines (all start not done) */
  subtasks?: string[];
  labels: string[];
  repeat: Repeat | null;
}

export async function insertTasks(items: NewTaskInput[], today: string): Promise<number> {
  if (!items.length) return 0;
  return transaction(async (c: PoolClient) => {
    const now = Date.now();
    for (const [i, t] of items.entries()) {
      const due = t.repeat && !t.due_date ? today : t.due_date;
      await c.query(
        `INSERT INTO tasks (id, space_id, title, priority, status, done, due_date, note, labels, repeat, repeat_count, sort, created_at, updated_at, deleted, priorities, subtasks)
         VALUES ($1,$2,$3,$4,$5,false,$6,$7,$8::jsonb,$9::jsonb,0,0,$10,$10,false,$11::jsonb,$12::jsonb)`,
        [
          randomUUID(),
          t.space_id,
          t.title,
          legacyPriority(t.priorities),
          t.status,
          due,
          t.note,
          JSON.stringify(t.labels),
          t.repeat ? JSON.stringify(t.repeat) : null,
          now + i,
          JSON.stringify(normalizePriorities(t.priorities)),
          JSON.stringify(
            (t.subtasks ?? [])
              .slice(0, MAX_SUBTASKS)
              .map((title) => title.trim().slice(0, MAX_SUBTASK_TITLE))
              .filter(Boolean)
              .map((title) => ({ id: randomUUID(), title, done: false })),
          ),
        ],
      );
    }
    return items.length;
  });
}

export interface Summary {
  open_total: number;
  due_today: number;
  due_next_7_days: number;
  no_due_date: number;
  by_priority: Record<string, number>;
  by_space: Record<string, number>;
  top_important: TaskView[];
}

export function summarize(tasks: Task[], spaces: Space[], today: string, order: PriorityOrder = makePriorityOrder()): Summary {
  const names = new Map(spaces.map((s) => [s.id, s.name]));
  const open = tasks.filter((t) => !t.done);
  const week = addDays(today, 7);
  /** a task with several priorities is counted under each of them */
  const by_priority: Record<string, number> = {};
  const by_space: Record<string, number> = {};
  for (const t of open) {
    for (const id of t.priorities.length ? t.priorities : ["none"]) {
      const label = id === "none" ? "ללא עדיפות" : (order.byId.get(id)?.name ?? id);
      by_priority[label] = (by_priority[label] ?? 0) + 1;
    }
    const n = names.get(t.space_id) ?? "?";
    by_space[n] = (by_space[n] ?? 0) + 1;
  }
  return {
    open_total: open.length,
    due_today: open.filter((t) => t.due_date === today).length,
    due_next_7_days: open.filter((t) => t.due_date && t.due_date >= today && t.due_date <= week).length,
    no_due_date: open.filter((t) => !t.due_date).length,
    by_priority,
    by_space,
    top_important: [...open].sort(order.compareTasks).slice(0, 10).map((t) => toView(t, names, order)),
  };
}
