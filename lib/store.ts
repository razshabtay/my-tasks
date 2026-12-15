"use client";

import { useMemo, useSyncExternalStore } from "react";
import { idbDelete, idbGet, idbGetAll, idbPut, idbPutMany } from "./client-db";
import { todayStr } from "./dates";
import {
  MANUAL_BASE,
  makePriorityOrder,
  normalizePriorities,
  resolvePriorities,
  toSaved,
  type PriorityDef,
  type PriorityOrder,
} from "./priority";
import { advanceRecurring, withoutAnchor } from "./recurrence";
import { legacyNotes, sortNotes } from "./notes";
import { rolloverUpdates } from "./rollover";
import { safeMime } from "./validate";
import type { Attachment, Note, Priority, Repeat, Setting, Space, Status, Subtask, SyncPayload, Task } from "./types";

/* ------------------------------------------------------------------ state */

export interface SyncState {
  status: "idle" | "syncing" | "offline" | "error";
  /** number of local changes not yet sent to the cloud */
  pending: number;
  lastSync: number | null;
  /** false until the very first successful pull (a brand-new device needs the internet once) */
  firstSyncDone: boolean;
}

export interface AppState {
  ready: boolean;
  spaces: Space[];
  tasks: Task[];
  attachments: Attachment[];
  notes: Note[];
  settings: Record<string, Setting>;
  sync: SyncState;
}

let state: AppState = {
  ready: false,
  spaces: [],
  tasks: [],
  attachments: [],
  notes: [],
  settings: {},
  sync: { status: "idle", pending: 0, lastSync: null, firstSyncDone: false },
};

const listeners = new Set<() => void>();

function setState(patch: Partial<AppState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

function setSync(patch: Partial<SyncState>) {
  setState({ sync: { ...state.sync, ...patch } });
}

export function getState(): AppState {
  return state;
}

export function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useAppState(): AppState {
  return useSyncExternalStore(subscribe, getState, getState);
}

/* ---------------------------------------------------------------- helpers */

/** Records saved by an older app version only have the single `priority`; give them the `priorities` list instead. */
function normalizeTask(t: Task): Task {
  // an older record (or one pulled from the server) may have no checklist yet
  if (Array.isArray(t.priorities) && t.priority === undefined && Array.isArray(t.subtasks)) return t;
  const { priority, ...rest } = t;
  return { ...rest, priorities: normalizePriorities(t.priorities, priority), subtasks: Array.isArray(t.subtasks) ? t.subtasks : [] };
}

const now = () => Date.now();
const uid = () => crypto.randomUUID();

/** Strictly newer than the previous version, even if two edits land in the same millisecond. */
const bump = (prev: number) => Math.max(now(), prev + 1);

type Table = "spaces" | "tasks" | "attachments" | "notes" | "settings";
interface OutboxEntry {
  key: string;
  table: Table;
  id: string;
}

const outboxKeys = new Set<string>();

function queue(table: Table, id: string) {
  const key = `${table}:${id}`;
  if (!outboxKeys.has(key)) {
    outboxKeys.add(key);
    setSync({ pending: outboxKeys.size });
  }
  void idbPut("outbox", { key, table, id } satisfies OutboxEntry);
  scheduleSync();
}

function swallow(e: unknown) {
  console.error("local store write failed", e);
}

/* -------------------------------------------------------------------- init */

let initPromise: Promise<void> | null = null;

export function initStore(): Promise<void> {
  if (!initPromise) initPromise = doInit();
  return initPromise;
}

async function doInit() {
  const [spaces, tasks, attachments, notes, settings, outbox, cursor, firstDone, last, notesPull] = await Promise.all([
    idbGetAll<Space>("spaces"),
    idbGetAll<Task>("tasks"),
    idbGetAll<Attachment>("attachments"),
    idbGetAll<Note>("notes"),
    idbGetAll<Setting>("settings"),
    idbGetAll<OutboxEntry>("outbox"),
    idbGet<{ key: string; value: number }>("meta", "cursor"),
    idbGet<{ key: string; value: boolean }>("meta", "firstSyncDone"),
    idbGet<{ key: string; value: number }>("meta", "lastSync"),
    idbGet<{ key: string; value: boolean }>("meta", "notesPull"),
  ]);
  outbox.forEach((o) => outboxKeys.add(o.key));
  // A device that last synced with a version that did not know notes moved its cursor past the notes other devices made meanwhile
  // (the server counts them in the cursor), so they would never reach it. The first pull of this version starts again from the beginning;
  // merging is by `updated_at`, so nothing local is overwritten.
  syncCursor = notesPull?.value === true ? (cursor?.value ?? 0) : 0;
  setState({
    ready: true,
    spaces,
    tasks: tasks.map(normalizeTask),
    attachments,
    notes,
    settings: Object.fromEntries(settings.map((s) => [s.key, s])),
    sync: {
      status: "idle",
      pending: outboxKeys.size,
      lastSync: last?.value ?? null,
      firstSyncDone: firstDone?.value === true,
    },
  });

  window.addEventListener("online", () => void syncNow());
  window.addEventListener("offline", () => setSync({ status: "offline" }));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void syncNow();
  });
  setInterval(() => {
    if (document.visibilityState === "visible") void syncNow();
  }, 60_000);
  if (!navigator.onLine) setSync({ status: "offline" });
  void syncNow();
}

/* --------------------------------------------------------------------- sync */

let syncCursor = 0;
let pulledThisRun = false; // a pull finished in this session, so what other devices did meanwhile is known here
let pulledOnDay: string | null = null; // the (local) day on which the last finished pull began
let again = false;
let currentRun: Promise<boolean> | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

function scheduleSync() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), 700);
}

function pickTable(table: Table, id: string): { rec: Space | Task | Attachment | Note | Setting | undefined } {
  switch (table) {
    case "spaces":
      return { rec: state.spaces.find((x) => x.id === id) };
    case "tasks":
      return { rec: state.tasks.find((x) => x.id === id) };
    case "attachments":
      return { rec: state.attachments.find((x) => x.id === id) };
    case "notes":
      return { rec: state.notes.find((x) => x.id === id) };
    case "settings":
      return { rec: state.settings[id] };
  }
}

/** Send local changes, receive remote ones, upload pending photos. Safe to call any time. */
export function syncNow(): Promise<boolean> {
  if (!state.ready) return Promise.resolve(false);
  if (currentRun) {
    // a sync is already running: ask it for one more pass and let the caller wait for the whole thing
    again = true;
    return currentRun;
  }
  currentRun = runSync().finally(() => {
    currentRun = null;
  });
  return currentRun;
}

async function runSync(): Promise<boolean> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    setSync({ status: "offline" });
    return false;
  }
  setSync({ status: "syncing" });
  try {
    do {
      again = false;
      const dayAtStart = todayStr();
      const entries = [...outboxKeys].map((key) => {
        const i = key.indexOf(":");
        return { key, table: key.slice(0, i) as Table, id: key.slice(i + 1) };
      });
      const changes: Record<string, unknown[]> = {};
      const sent = new Map<string, number>(); // key -> updated_at that was sent
      const orphaned: string[] = []; // outbox entries whose record no longer exists
      for (const e of entries) {
        const { rec } = pickTable(e.table, e.id);
        if (!rec) {
          orphaned.push(e.key);
          continue;
        }
        (changes[e.table] ??= []).push(rec);
        sent.set(e.key, (rec as { updated_at: number }).updated_at);
      }
      const ctrl = new AbortController();
      const to = setTimeout(() => ctrl.abort(), 25_000);
      let res: Response;
      try {
        res = await fetch("/api/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ since: syncCursor, changes }),
          signal: ctrl.signal,
        });
      } finally {
        clearTimeout(to);
      }
      if (!res.ok) throw new Error(`sync ${res.status}`);
      const data = (await res.json()) as Required<SyncPayload> & { cursor: number };
      data.notes ??= []; // a server that does not know notes yet

      // Drop outbox entries that were sent and not edited again meanwhile.
      const cleared: string[] = [...orphaned];
      for (const [key, sentAt] of sent) {
        const i = key.indexOf(":");
        const { rec } = pickTable(key.slice(0, i) as Table, key.slice(i + 1));
        if (!rec || (rec as { updated_at: number }).updated_at === sentAt) cleared.push(key);
      }
      for (const key of cleared) {
        outboxKeys.delete(key);
        void idbDelete("outbox", key);
      }

      await mergePulled(data);
      pulledThisRun = true;
      pulledOnDay = dayAtStart;
      syncCursor = Math.max(syncCursor, data.cursor);
      await idbPutMany("meta", [
        { key: "cursor", value: syncCursor },
        { key: "firstSyncDone", value: true },
        { key: "notesPull", value: true },
        { key: "lastSync", value: now() },
      ]);
      setSync({ pending: outboxKeys.size, lastSync: now(), firstSyncDone: true });
      await uploadPendingBlobs();
      if (outboxKeys.size > 0 && sent.size > 0) again = true; // edits made while syncing
    } while (again);
    setSync({ status: "idle" });
    return true;
  } catch (e) {
    console.warn("sync failed", e);
    setSync({ status: navigator.onLine ? "error" : "offline", pending: outboxKeys.size });
    return false;
  }
}

function newer<T extends { updated_at: number }>(incoming: T, local: T | undefined): boolean {
  return !local || incoming.updated_at > local.updated_at;
}

async function mergePulled(data: Required<SyncPayload>) {
  const spaces = new Map(state.spaces.map((x) => [x.id, x]));
  const tasks = new Map(state.tasks.map((x) => [x.id, x]));
  const atts = new Map(state.attachments.map((x) => [x.id, x]));
  const notes = new Map(state.notes.map((x) => [x.id, x]));
  const settings = { ...state.settings };
  const ch = { spaces: [] as Space[], tasks: [] as Task[], atts: [] as Attachment[], notes: [] as Note[], settings: [] as Setting[] };

  for (const s of data.spaces) {
    if (newer(s, spaces.get(s.id))) {
      spaces.set(s.id, s);
      ch.spaces.push(s);
    }
  }
  for (const raw of data.tasks) {
    if (newer(raw, tasks.get(raw.id))) {
      const t = normalizeTask(raw);
      tasks.set(t.id, t);
      ch.tasks.push(t);
    }
  }
  for (const a of data.attachments) {
    if (newer(a, atts.get(a.id))) {
      atts.set(a.id, a);
      ch.atts.push(a);
      if (a.deleted) void idbDelete("blobs", a.id);
    }
  }
  for (const n of data.notes ?? []) {
    if (newer(n, notes.get(n.id))) {
      notes.set(n.id, n);
      ch.notes.push(n);
    }
  }
  for (const s of data.settings) {
    if (newer(s, settings[s.key])) {
      settings[s.key] = s;
      ch.settings.push(s);
    }
  }

  if (!ch.spaces.length && !ch.tasks.length && !ch.atts.length && !ch.notes.length && !ch.settings.length) return;
  await Promise.all([
    idbPutMany("spaces", ch.spaces),
    idbPutMany("tasks", ch.tasks),
    idbPutMany("attachments", ch.atts),
    idbPutMany("notes", ch.notes),
    idbPutMany("settings", ch.settings),
  ]);
  setState({
    spaces: [...spaces.values()],
    tasks: [...tasks.values()],
    attachments: [...atts.values()],
    notes: [...notes.values()],
    settings,
  });
}

interface BlobRow {
  id: string;
  blob: Blob;
  uploaded: boolean;
}

async function uploadPendingBlobs() {
  const rows = (await idbGetAll<BlobRow>("blobs")).filter((r) => !r.uploaded);
  for (const r of rows) {
    // the metadata row must reach the server first (it is, because the outbox was just flushed)
    if (outboxKeys.has(`attachments:${r.id}`)) continue;
    const att = state.attachments.find((a) => a.id === r.id);
    if (!att || att.deleted) {
      await idbDelete("blobs", r.id);
      continue;
    }
    const res = await fetch(`/api/attachments/${encodeURIComponent(r.id)}`, {
      method: "PUT",
      headers: { "Content-Type": att.mime || r.blob.type || "image/jpeg" },
      body: r.blob,
    });
    if (res.ok) await idbPut("blobs", { ...r, uploaded: true });
  }
}

/* ------------------------------------------------------------------ spaces */

export function createSpace(input: { name: string; color: string }): Space {
  const maxSort = state.spaces.filter((s) => !s.deleted).reduce((m, s) => Math.max(m, s.sort), -1);
  const space: Space = {
    id: uid(),
    name: input.name.trim(),
    color: input.color,
    sort: maxSort + 1,
    note: "",
    updated_at: now(),
    deleted: false,
  };
  setState({ spaces: [...state.spaces, space] });
  void idbPut("spaces", space).catch(swallow);
  queue("spaces", space.id);
  return space;
}

export function updateSpace(id: string, patch: Partial<Pick<Space, "name" | "color" | "note" | "sort">>) {
  const prev = state.spaces.find((s) => s.id === id);
  if (!prev) return;
  const next: Space = { ...prev, ...patch, updated_at: bump(prev.updated_at) };
  setState({ spaces: state.spaces.map((s) => (s.id === id ? next : s)) });
  void idbPut("spaces", next).catch(swallow);
  queue("spaces", id);
}

/** Saves a new manual order of the spaces (ids in the wanted order). Only spaces whose position changed are written. */
export function reorderSpaces(orderedIds: string[]) {
  orderedIds.forEach((id, i) => {
    const s = state.spaces.find((x) => x.id === id && !x.deleted);
    if (s && s.sort !== i) updateSpace(id, { sort: i });
  });
}

/** Soft-deletes the space together with its tasks and photos. */
export function deleteSpace(id: string) {
  const prev = state.spaces.find((s) => s.id === id);
  if (!prev) return;
  const space: Space = { ...prev, deleted: true, updated_at: bump(prev.updated_at) };
  const gone = state.tasks.filter((x) => x.space_id === id && !x.deleted).map((x) => ({ ...x, deleted: true, updated_at: bump(x.updated_at) }));
  const goneIds = new Set(gone.map((x) => x.id));
  const goneAtts = state.attachments
    .filter((a) => goneIds.has(a.task_id) && !a.deleted)
    .map((a) => ({ ...a, deleted: true, updated_at: bump(a.updated_at) }));
  const goneNotes = state.notes.filter((n) => n.space_id === id && !n.deleted).map((n) => ({ ...n, deleted: true, updated_at: bump(n.updated_at) }));
  setState({
    spaces: state.spaces.map((s) => (s.id === id ? space : s)),
    tasks: state.tasks.map((x) => gone.find((g) => g.id === x.id) ?? x),
    attachments: state.attachments.map((a) => goneAtts.find((g) => g.id === a.id) ?? a),
    notes: state.notes.map((n) => goneNotes.find((g) => g.id === n.id) ?? n),
  });
  void idbPutMany("notes", goneNotes).catch(swallow);
  goneNotes.forEach((n) => queue("notes", n.id));
  void idbPut("spaces", space).catch(swallow);
  void idbPutMany("tasks", gone).catch(swallow);
  void idbPutMany("attachments", goneAtts).catch(swallow);
  queue("spaces", id);
  gone.forEach((x) => queue("tasks", x.id));
  goneAtts.forEach((a) => {
    queue("attachments", a.id);
    void idbDelete("blobs", a.id);
  });
}

/* ------------------------------------------------------------------- tasks */

export interface NewTask {
  space_id: string;
  title: string;
  priorities?: Priority[];
  status?: Status;
  due_date?: string | null;
  note?: string;
  subtasks?: Subtask[];
  labels?: string[];
  repeat?: Repeat | null;
}

export function createTask(input: NewTask, id?: string): Task {
  const t = now();
  const task: Task = {
    id: id ?? uid(),
    space_id: input.space_id,
    title: input.title.trim(),
    priorities: normalizePriorities(input.priorities),
    status: input.status ?? "todo",
    done: false,
    done_at: null,
    due_date: input.due_date ?? null,
    note: input.note ?? "",
    subtasks: input.subtasks ?? [],
    labels: input.labels ?? [],
    repeat: input.repeat ?? null,
    repeat_count: 0,
    sort: 0,
    created_at: t,
    updated_at: t,
    deleted: false,
  };
  setState({ tasks: [...state.tasks, task] });
  void idbPut("tasks", task).catch(swallow);
  queue("tasks", task.id);
  return task;
}

export type TaskPatch = Partial<
  Pick<Task, "space_id" | "title" | "priorities" | "status" | "due_date" | "note" | "subtasks" | "labels" | "repeat" | "done" | "done_at" | "repeat_count" | "deleted" | "sort">
>;

export function updateTask(id: string, patch: TaskPatch, opts: { keepAnchor?: boolean } = {}): Task | undefined {
  const prev = state.tasks.find((x) => x.id === id);
  if (!prev) return undefined;
  // a new day, or new priorities, mean the old hand-placed position no longer applies: it slots in by priority again
  const dueChanged = patch.due_date !== undefined && patch.due_date !== prev.due_date;
  const prioChanged = patch.priorities !== undefined && !samePriorities(patch.priorities, prev.priorities);
  const resetSort = patch.sort === undefined && prev.sort >= MANUAL_BASE && (dueChanged || prioChanged);
  let next: Task = { ...prev, ...patch, ...(resetSort ? { sort: 0 } : {}), updated_at: bump(prev.updated_at) };
  // a date chosen by hand starts a new rhythm: the "carried over from" marker of a repeating task goes (only rollOverdue keeps it)
  if (dueChanged && !opts.keepAnchor && next.repeat?.anchor) next = { ...next, repeat: withoutAnchor(next.repeat) };
  setState({ tasks: state.tasks.map((x) => (x.id === id ? next : x)) });
  void idbPut("tasks", next).catch(swallow);
  queue("tasks", id);
  return next;
}

function samePriorities(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((x) => b.includes(x));
}

/** Forgets the hand-placed order of these tasks: they go back to the automatic order by priority. */
export function resetManualOrder(ids: string[]) {
  for (const id of ids) {
    const t = state.tasks.find((x) => x.id === id && !x.deleted);
    if (t && t.sort !== 0) updateTask(id, { sort: 0 });
  }
}

/** Puts a task back exactly as it was (undo). */
export function restoreTask(before: Task) {
  const prev = state.tasks.find((x) => x.id === before.id);
  const next: Task = { ...before, updated_at: bump(prev?.updated_at ?? before.updated_at) };
  setState({ tasks: prev ? state.tasks.map((x) => (x.id === before.id ? next : x)) : [...state.tasks, next] });
  void idbPut("tasks", next).catch(swallow);
  queue("tasks", before.id);
}

export type CompleteResult =
  | { kind: "done"; before: Task }
  | { kind: "advanced"; before: Task; next: string }
  | { kind: "deleted"; before: Task };

/**
 * The check-circle:
 *  - open task            -> done (grey, sinks to the bottom)
 *  - open recurring task  -> jumps to its next due date (does NOT stay done)
 *  - done task            -> deleted for good (undo available in the UI)
 */
export function toggleComplete(id: string, today: string = todayStr()): CompleteResult | undefined {
  const task = state.tasks.find((x) => x.id === id);
  if (!task || task.deleted) return undefined;
  if (task.done) {
    updateTask(id, { deleted: true });
    removeAttachmentsOfTask(id);
    return { kind: "deleted", before: task };
  }
  if (task.repeat) {
    const adv = advanceRecurring(task.due_date, task.repeat, task.repeat_count, today);
    if (!adv.finished) {
      updateTask(id, { due_date: adv.due_date, repeat: adv.repeat, repeat_count: adv.repeat_count, status: "todo" });
      return { kind: "advanced", before: task, next: adv.due_date };
    }
    updateTask(id, { done: true, done_at: now(), repeat_count: adv.repeat_count });
    return { kind: "done", before: task };
  }
  updateTask(id, { done: true, done_at: now() });
  return { kind: "done", before: task };
}

export function deleteTask(id: string): Task | undefined {
  const task = state.tasks.find((x) => x.id === id);
  if (!task) return undefined;
  updateTask(id, { deleted: true });
  removeAttachmentsOfTask(id);
  return task;
}

/* ------------------------------------------------------------- attachments */

function removeAttachmentsOfTask(taskId: string) {
  const mine = state.attachments.filter((a) => a.task_id === taskId && !a.deleted);
  if (!mine.length) return;
  const gone = mine.map((a) => ({ ...a, deleted: true, updated_at: bump(a.updated_at) }));
  setState({ attachments: state.attachments.map((a) => gone.find((g) => g.id === a.id) ?? a) });
  void idbPutMany("attachments", gone).catch(swallow);
  gone.forEach((a) => {
    queue("attachments", a.id);
    void idbDelete("blobs", a.id);
  });
}

/** Saves a (already compressed) photo locally first; it uploads when there is a connection. */
export async function addAttachment(taskId: string, blob: Blob, name?: string): Promise<Attachment> {
  const t = now();
  const att: Attachment = {
    id: uid(),
    task_id: taskId,
    mime: safeMime(blob.type || (name ? "application/octet-stream" : "image/jpeg")),
    ...(name ? { name } : {}),
    size: blob.size,
    created_at: t,
    updated_at: t,
    deleted: false,
  };
  await idbPut("blobs", { id: att.id, blob, uploaded: false } satisfies BlobRow);
  setState({ attachments: [...state.attachments, att] });
  void idbPut("attachments", att).catch(swallow);
  queue("attachments", att.id);
  return att;
}

export function deleteAttachment(id: string) {
  const prev = state.attachments.find((a) => a.id === id);
  if (!prev) return;
  const next = { ...prev, deleted: true, updated_at: bump(prev.updated_at) };
  setState({ attachments: state.attachments.map((a) => (a.id === id ? next : a)) });
  void idbPut("attachments", next).catch(swallow);
  void idbDelete("blobs", id);
  queue("attachments", id);
}

/** The photo bytes if this device has them, else null (then use the /api/attachments URL). */
export async function getLocalBlob(id: string): Promise<Blob | null> {
  const row = await idbGet<BlobRow>("blobs", id);
  return row?.blob ?? null;
}

/**
 * Open tasks whose day has passed move to today (see `rolloverUpdates`). Only after a pull that began on this same day: until then another
 * device may already have ticked a task off (or moved it on to its next date), and moving this stale copy would give it a newer timestamp and
 * undo that, so the task would "come back". When the day turns on an app that stayed open, this waits for the next pull (`needsPullForRollover`
 * asks for it). Returns the tasks as they were, for "undo".
 */
export function rollOverdue(today: string): Task[] {
  if (!state.ready || !pulledThisRun || pulledOnDay !== today) return [];
  const before: Task[] = [];
  for (const u of rolloverUpdates(state.tasks, today)) {
    const prev = state.tasks.find((t) => t.id === u.id);
    if (!prev) continue;
    before.push(prev);
    updateTask(u.id, { due_date: u.due_date, ...(u.repeat ? { repeat: u.repeat } : {}) }, { keepAnchor: true });
  }
  return before;
}

/** True when the day turned since the last pull, so a roll-over would still act on possibly stale tasks: pull first. */
export function needsPullForRollover(today: string): boolean {
  return state.ready && pulledOnDay !== today;
}

/* ------------------------------------------------------------------- notes */

export function createNote(spaceId: string, text = ""): Note {
  const t = now();
  const note: Note = { id: uid(), space_id: spaceId, text, created_at: t, updated_at: t, deleted: false };
  setState({ notes: [...state.notes, note] });
  void idbPut("notes", note).catch(swallow);
  queue("notes", note.id);
  return note;
}

/** Writes a note with a fixed id (created on the first non-empty save, so a device that has not pulled yet never overwrites text typed elsewhere). */
export function saveFixedNote(id: string, spaceId: string, text: string) {
  const prev = state.notes.find((n) => n.id === id);
  if (prev) {
    if (prev.deleted) {
      const next: Note = { ...prev, deleted: false, text, updated_at: bump(prev.updated_at) };
      setState({ notes: state.notes.map((n) => (n.id === id ? next : n)) });
      void idbPut("notes", next).catch(swallow);
      queue("notes", id);
    } else updateNote(id, text);
    return;
  }
  if (!text.trim()) return;
  const t = now();
  const note: Note = { id, space_id: spaceId, text, created_at: t, updated_at: t, deleted: false };
  setState({ notes: [...state.notes, note] });
  void idbPut("notes", note).catch(swallow);
  queue("notes", id);
}

export function updateNote(id: string, text: string) {
  const prev = state.notes.find((n) => n.id === id);
  if (!prev || prev.text === text) return;
  const next: Note = { ...prev, text, updated_at: bump(prev.updated_at) };
  setState({ notes: state.notes.map((n) => (n.id === id ? next : n)) });
  void idbPut("notes", next).catch(swallow);
  queue("notes", id);
}

export function deleteNote(id: string) {
  const prev = state.notes.find((n) => n.id === id);
  if (!prev || prev.deleted) return;
  const next: Note = { ...prev, deleted: true, updated_at: bump(prev.updated_at) };
  setState({ notes: state.notes.map((n) => (n.id === id ? next : n)) });
  void idbPut("notes", next).catch(swallow);
  queue("notes", id);
  removeAttachmentsOfTask(id);
}

/** Saves the order the user dragged the notes into (`orderedIds` = top first) as hand-made positions 1..n; only notes whose position changed are touched. */
export function reorderNotes(orderedIds: string[]) {
  const changed: Note[] = [];
  const next = state.notes.map((n) => {
    const i = orderedIds.indexOf(n.id);
    if (i < 0 || n.sort === i + 1) return n;
    const m: Note = { ...n, sort: i + 1, updated_at: bump(n.updated_at) };
    changed.push(m);
    return m;
  });
  if (!changed.length) return;
  setState({ notes: next });
  for (const n of changed) {
    void idbPut("notes", n).catch(swallow);
    queue("notes", n.id);
  }
}

/** The live notes of a space (or of the dashboard) in list order (see `sortNotes`). */
export function notesOf(spaceId: string, s: AppState = state): Note[] {
  return sortNotes(s.notes.filter((n) => n.space_id === spaceId && !n.deleted));
}

let legacyDone = false;
/**
 * Once per run, after the first pull of the session (so the notes other devices already carried over are known): each space's old single note, and the
 * dashboard's, become the first note of that space. The old texts are left where they are (nothing is erased); see `legacyNotes`.
 */
export function migrateLegacyNotes() {
  if (legacyDone || !state.ready || !pulledThisRun) return;
  legacyDone = true;
  const dash = state.settings["dashboardNote"]?.value;
  const made = legacyNotes(state.spaces, typeof dash === "string" ? dash : "", new Set(state.notes.map((n) => n.id)));
  if (!made.length) return;
  setState({ notes: [...state.notes, ...made] });
  void idbPutMany("notes", made).catch(swallow);
  made.forEach((n) => queue("notes", n.id));
}

/* ---------------------------------------------------------------- settings */

export function getSetting<T>(key: string, fallback: T): T {
  const s = state.settings[key];
  return s ? (s.value as T) : fallback;
}

export function setSetting(key: string, value: unknown) {
  const prev = state.settings[key];
  const next: Setting = { key, value, updated_at: bump(prev?.updated_at ?? 0) };
  setState({ settings: { ...state.settings, [key]: next } });
  void idbPut("settings", next).catch(swallow);
  queue("settings", key);
}

/* ------------------------------------------------------------- priorities */

const PRIORITIES_KEY = "priorities";

/** The priority definitions (built-ins + the user's own) and the ordering rules built on them. */
export function usePriorities(): PriorityOrder {
  const saved = useAppState().settings[PRIORITIES_KEY]?.value;
  return useMemo(() => makePriorityOrder(resolvePriorities(saved)), [saved]);
}

export function getPriorityOrder(): PriorityOrder {
  return makePriorityOrder(resolvePriorities(state.settings[PRIORITIES_KEY]?.value));
}

/** Saves the whole ordered list (synced to every device). */
export function savePriorities(defs: PriorityDef[]) {
  setSetting(PRIORITIES_KEY, toSaved(defs));
}

/** Removes a user-made priority everywhere: from the list and from every task that carried it. */
export function deletePriority(id: string) {
  const defs = getPriorityOrder().defs;
  if (!defs.some((d) => d.id === id && !d.builtin)) return;
  savePriorities(defs.filter((d) => d.id !== id));
  for (const t of state.tasks) {
    if (!t.deleted && t.priorities.includes(id)) updateTask(t.id, { priorities: t.priorities.filter((p) => p !== id) });
  }
}

/* -------------------------------------------------------------- selectors */

export function activeSpaces(s: AppState = state): Space[] {
  return s.spaces.filter((x) => !x.deleted).sort((a, b) => a.sort - b.sort);
}

export function tasksOf(spaceId: string, s: AppState = state): Task[] {
  return s.tasks.filter((t) => t.space_id === spaceId && !t.deleted);
}

export function attachmentsOf(taskId: string, s: AppState = state): Attachment[] {
  return s.attachments.filter((a) => a.task_id === taskId && !a.deleted).sort((a, b) => a.created_at - b.created_at);
}
