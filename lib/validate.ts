import { isDateStr } from "./dates";
import { legacyPriority, normalizePriorities } from "./priority";
import { normalizeRepeat } from "./recurrence";
import { cleanSubtasks } from "./subtasks";
import type { Attachment, Note, Setting, Space, Subtask, Task } from "./types";

/** A task as it arrives from a device. `subtasks` is null when the sender did not include the field (an older app version). */
export type IncomingTask = Omit<Task, "subtasks"> & { subtasks: Subtask[] | null };

const str = (x: unknown, max: number, fallback = ""): string =>
  typeof x === "string" ? x.slice(0, max) : fallback;
const num = (x: unknown, fallback = 0): number => (typeof x === "number" && Number.isFinite(x) ? x : fallback);
const idOk = (x: unknown): x is string => typeof x === "string" && x.length > 0 && x.length <= 80;

export function sanitizeSpace(x: unknown): Space | null {
  const o = x as Partial<Space> | null;
  if (!o || !idOk(o.id)) return null;
  const name = str(o.name, 80).trim();
  if (!name) return null;
  return {
    id: o.id,
    name,
    color: typeof o.color === "string" && /^#[0-9a-fA-F]{6}$/.test(o.color) ? o.color : "#475569",
    sort: Math.floor(num(o.sort)),
    note: str(o.note, 100_000),
    updated_at: num(o.updated_at, Date.now()),
    deleted: o.deleted === true,
  };
}

export function sanitizeTask(x: unknown): IncomingTask | null {
  const o = x as Partial<Task> | null;
  if (!o || !idOk(o.id) || !idOk(o.space_id)) return null;
  const title = str(o.title, 500).trim();
  if (!title) return null;
  const now = Date.now();
  // an older app version only sends the single `priority`; derive the list from it
  const priorities = normalizePriorities(o.priorities, o.priority);
  return {
    id: o.id,
    space_id: o.space_id,
    title,
    priorities,
    priority: legacyPriority(priorities),
    status: o.status === "doing" ? "doing" : "todo",
    done: o.done === true,
    done_at: o.done_at == null ? null : num(o.done_at, now),
    due_date: isDateStr(o.due_date) ? o.due_date : null,
    note: str(o.note, 20_000),
    subtasks: Array.isArray(o.subtasks) ? cleanSubtasks(o.subtasks) : null,
    labels: Array.isArray(o.labels)
      ? o.labels.filter((l): l is string => typeof l === "string").map((l) => l.slice(0, 40)).slice(0, 20)
      : [],
    repeat: normalizeRepeat(o.repeat),
    repeat_count: Math.max(0, Math.floor(num(o.repeat_count))),
    sort: Math.floor(num(o.sort)),
    created_at: num(o.created_at, now),
    updated_at: num(o.updated_at, now),
    deleted: o.deleted === true,
  };
}

/** Photos keep their type; documents only the common kinds (they are served back as downloads); anything else is stored as plain bytes. */
export const DOC_MIMES = [
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/msword",
  "application/vnd.ms-excel",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/zip",
];
export function safeMime(mime: string): string {
  const m = mime.toLowerCase();
  if (/^image\/(jpeg|png|gif|webp|heic|heif|avif|bmp)$/.test(m)) return m;
  return DOC_MIMES.includes(m) ? m : "application/octet-stream";
}

export function sanitizeAttachment(x: unknown): Attachment | null {
  const o = x as Partial<Attachment> | null;
  if (!o || !idOk(o.id) || !idOk(o.task_id)) return null;
  const mime = safeMime(str(o.mime, 100));
  const name = typeof o.name === "string" ? o.name.replace(/[\u0000-\u001f\\/"]/g, "").trim().slice(0, 200) : "";
  const now = Date.now();
  return {
    id: o.id,
    task_id: o.task_id,
    mime,
    // an older app does not send it: leave undefined so the server keeps the name it has
    ...(name ? { name } : {}),
    size: Math.max(0, Math.floor(num(o.size))),
    created_at: num(o.created_at, now),
    updated_at: num(o.updated_at, now),
    deleted: o.deleted === true,
  };
}

export function sanitizeNote(x: unknown): Note | null {
  const o = x as Partial<Note> | null;
  if (!o || !idOk(o.id) || !idOk(o.space_id)) return null;
  const now = Date.now();
  return {
    id: o.id,
    space_id: o.space_id,
    text: str(o.text, 100_000),
    created_at: num(o.created_at, now),
    updated_at: num(o.updated_at, now),
    deleted: o.deleted === true,
    // an older app does not send it: leave undefined so the server keeps the position it has
    ...(o.sort === undefined ? {} : { sort: Math.max(0, Math.min(100_000, Math.floor(num(o.sort)))) }),
  };
}

export function sanitizeSetting(x: unknown): Setting | null {
  const o = x as Partial<Setting> | null;
  if (!o || typeof o.key !== "string" || !o.key || o.key.length > 80) return null;
  if (o.value === undefined) return null;
  const json = JSON.stringify(o.value);
  // the dashboard note is free text like a space note; the other settings are small
  if (json.length > (o.key === "dashboardNote" ? 100_500 : 20_000)) return null;
  // written by the server only (see lib/inbox.ts): a device must never overwrite it
  if (o.key === "inbox") return null;
  return { key: o.key, value: o.value, updated_at: num(o.updated_at, Date.now()) };
}
