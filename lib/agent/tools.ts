import { randomUUID } from "node:crypto";
import { isDateStr } from "../dates";
import { query } from "../db";
import { GROK_PENDING_TTL_MS } from "../inbox";
import { MANUAL_BASE, type PriorityOrder } from "../priority";
import { searchNotes } from "../notes";
import { normalizeRepeat } from "../recurrence";
import type { Space, Status } from "../types";
import { delegateToGrok, gmailConnected, grokConfigured, isEmail, sendGmail } from "./external";
import { addInboxItem } from "./inbox-server";
import {
  arrangeTasks,
  cleanPatch,
  cleanPriorityRefs,
  deleteTasks,
  insertTasks,
  loadNotesInScope,
  loadTasks,
  summarize,
  toView,
  updateTasks,
  type NewTaskInput,
  type TaskFilter,
  type TaskPatch,
} from "./server-tasks";

/** More than this many tasks (or any delete / external action) needs the user's explicit OK. */
export const CONFIRM_OVER = 3;
/** Tasks and reminders that Botti sends are added by themselves, up to this many per message. */
export const GROK_AUTO_ADD = 10;

export interface AgentCtx {
  today: string;
  /** spaces the user selected — the hard limit of what the agent may touch */
  spaces: Space[];
  /** the user's priority definitions and the ordering rules built on them */
  order: PriorityOrder;
  /**
   * Who is asking. "grok" = Botti, through the inbound endpoint: it may add tasks and reminders by itself,
   * everything else is parked for the user's approval (with the PIN) for a week.
   */
  source?: "app" | "grok";
}

export type Payload =
  | { tool: "add_tasks"; tasks: NewTaskInput[] }
  | { tool: "update_tasks"; ids: string[]; patch: TaskPatch }
  | { tool: "delete_tasks"; ids: string[] }
  | { tool: "arrange_tasks"; mode: "by_priority" | "custom"; ids: string[] }
  | { tool: "send_gmail"; to: string; subject: string; body: string }
  | { tool: "delegate_to_grok"; instruction: string };

export interface PendingInfo {
  id: string;
  tool: Payload["tool"];
  summary: string;
  count: number;
  preview: string[];
  requiresPin: boolean;
}

interface Plan {
  payload: Payload;
  count: number;
  summary: string;
  preview: string[];
  requiresPin: boolean;
  needsConfirm: boolean;
}

export type Outcome =
  | { kind: "result"; result: unknown; changed: boolean }
  | { kind: "pending"; pending: PendingInfo };

/* ---------------------------------------------------------- tool schemas */

/** One line per priority for the model: id, name, meaning. */
export function priorityLegend(order: PriorityOrder): string {
  return order.defs.map((d) => `${d.id} = ${d.name}${d.builtin && d.long !== d.name ? ` (${d.long})` : ""}`).join("; ");
}

const FILTER = (order: PriorityOrder) => ({
  type: "object",
  description:
    "Which tasks. All fields optional and combined with AND. The server already limits everything to the spaces the user selected.",
  properties: {
    ids: { type: "array", items: { type: "string" }, description: "Exact task ids (from read_tasks)." },
    space_ids: { type: "array", items: { type: "string" }, description: "Narrow to some of the selected spaces (space ids)." },
    status: { type: "string", enum: ["open", "done", "all"], description: "Default open." },
    priorities: {
      type: "array",
      items: { type: "string" },
      description: `Tasks that have AT LEAST ONE of these priorities (id or name), or "none" for tasks without any. Known: ${priorityLegend(order)}.`,
    },
    priorities_all: {
      type: "array",
      items: { type: "string" },
      description: "Tasks that have ALL of these priorities (id or name).",
    },
    due_before: { type: "string", description: "YYYY-MM-DD, tasks due strictly before this date." },
    due_after: { type: "string", description: "YYYY-MM-DD, tasks due strictly after this date." },
    due_on: { type: "string", description: "YYYY-MM-DD, tasks due exactly on this date." },
    has_due: { type: "boolean", description: "true = has a due date, false = no due date." },
    repeating: { type: "boolean" },
    text: { type: "string", description: "Substring to find in title or note." },
    label: { type: "string" },
  },
  additionalProperties: false,
});

const REPEAT = {
  type: "object",
  description: "Recurrence rule. Needs a due date (it is anchored on it).",
  properties: {
    unit: { type: "string", enum: ["day", "week", "month", "year"] },
    interval: { type: "integer", description: "Every N units, default 1." },
    weekdays: { type: "array", items: { type: "integer" }, description: "unit=week: 0=Sunday..6=Saturday." },
    monthMode: { type: "string", enum: ["date", "nth", "last"] },
    dayOfMonth: { type: "integer", description: "monthMode=date: 1-31." },
    nth: { type: "integer", description: "monthMode=nth: 1-4 or -1 for last." },
    nthWeekday: { type: "integer", description: "monthMode=nth: 0=Sunday..6=Saturday." },
    end: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["never", "date", "count"] },
        date: { type: "string" },
        count: { type: "integer" },
      },
    },
  },
  required: ["unit"],
};

const priorityDesc = (order: PriorityOrder) =>
  `A task can have any number of priorities, e.g. red together with pink. Use ids or names. Known: ${priorityLegend(order)}. Ordering: purple always first; then red, yellow, green, blue; pink ('כשבארץ יתעוררו') beats any other colour on the same task and sits after the traffic light.`;

export function toolDefs(order: PriorityOrder, source: "app" | "grok" = "app") {
  const FILTER_SCHEMA = FILTER(order);
  const defs: unknown[] = [
    {
      type: "function",
      function: {
        name: "read_tasks",
        description: "List tasks (with their ids) matching a filter, most important first. Use it to look before you change anything.",
        parameters: {
          type: "object",
          properties: { filter: FILTER_SCHEMA, limit: { type: "integer", description: "Max tasks to return, default 50, max 100." } },
        },
      },
    },
    {
      type: "function",
      function: {
        name: "add_tasks",
        description: "Create one or more tasks. Adding more than 3 needs the user's approval, which the system handles.",
        parameters: {
          type: "object",
          properties: {
            tasks: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  title: { type: "string" },
                  space: { type: "string", description: "Space name or id. Optional when only one space is selected." },
                  priorities: { type: "array", items: { type: "string" }, description: priorityDesc(order) },
                  due_date: { type: "string", description: "YYYY-MM-DD" },
                  note: { type: "string" },
                  subtasks: { type: "array", items: { type: "string" }, description: "A checklist inside the task: one short line per small step (up to 30). Use it for shopping lists and steps of one job." },
                  labels: { type: "array", items: { type: "string" } },
                  repeat: REPEAT,
                },
                required: ["title"],
              },
            },
          },
          required: ["tasks"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "update_tasks",
        description:
          "Change every task matching the filter. Use for marking done, changing priorities, postponing or moving to another day (set due_date), moving between spaces, renaming. Marking a recurring task done moves it to its next occurrence. More than 3 tasks needs the user's approval, which the system handles.",
        parameters: {
          type: "object",
          properties: {
            filter: FILTER_SCHEMA,
            patch: {
              type: "object",
              properties: {
                done: { type: "boolean" },
                priorities: { type: "array", items: { type: "string" }, description: `REPLACES all the task's priorities (empty list clears them). ${priorityDesc(order)}` },
                add_priorities: { type: "array", items: { type: "string" }, description: "Adds these priorities and keeps the existing ones." },
                remove_priorities: { type: "array", items: { type: "string" }, description: "Removes these priorities and keeps the rest." },
                due_date: { type: ["string", "null"], description: "YYYY-MM-DD, or null to clear." },
                title: { type: "string" },
                note: { type: "string" },
                space: { type: "string", description: "Move to this space (name or id)." },
                repeat: { anyOf: [REPEAT, { type: "null" }] },
                labels: { type: "array", items: { type: "string" } },
              },
            },
          },
          required: ["filter", "patch"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "delete_tasks",
        description: "Permanently delete every task matching the filter. Always needs the user's approval, which the system handles.",
        parameters: { type: "object", properties: { filter: FILTER_SCHEMA }, required: ["filter"] },
      },
    },
    {
      type: "function",
      function: {
        name: "arrange_tasks",
        description:
          "Re-order tasks inside the day columns of the dashboard / space boards. mode 'by_priority' forgets any hand-made order so every day goes back to the automatic traffic-light order (use it for 'sort by the traffic light'); the filter picks the tasks, default all open tasks. mode 'custom' puts exactly these tasks in exactly this order, first = top of the day (ordered_ids): pass ALL the tasks of that day in the order wanted (read them with read_tasks and filter.due_on first). Needs no approval. To move a task to ANOTHER day use update_tasks with due_date.",
        parameters: {
          type: "object",
          properties: {
            mode: { type: "string", enum: ["by_priority", "custom"] },
            filter: FILTER_SCHEMA,
            ordered_ids: { type: "array", items: { type: "string" }, description: "mode custom: task ids, first = top." },
          },
          required: ["mode"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "summarize_tasks",
        description:
          "Statistics for the selected spaces: totals, due today/this week, counts per priority and space, the most important tasks. Use it for questions about what matters most.",
        parameters: { type: "object", properties: { filter: FILTER_SCHEMA } },
      },
    },
  ];
  if (source === "app") {
    defs.push({
      type: "function",
      function: {
        name: "search_notes",
        description:
          "Search inside the TEXT of the user's notes (the free-writing notes of the selected spaces and of the dashboard). Finds notes that contain every word of the query; returns each note's title, where it lives and an excerpt around the hit. Read-only. For searching tasks use read_tasks with filter.text instead.",
        parameters: {
          type: "object",
          properties: {
            query: { type: "string", description: "Words to find, all of which must appear in the note." },
            limit: { type: "integer", description: "Max notes to return, default 10, max 20." },
          },
          required: ["query"],
        },
      },
    });
  }
  if (grokConfigured() && source === "app") {
    defs.push({
      type: "function",
      function: {
        name: "delegate_to_grok",
        description:
          "Hand a real-world job to the user's Grok Bot (an agent with its own computer and logged-in apps), e.g. send a WhatsApp message. Write a complete, self-contained instruction in Hebrew: who, what to say, any details. Fire-and-forget: the result appears in Grok Bot's own chat. Always needs the user's approval and PIN, which the system handles.",
        parameters: {
          type: "object",
          properties: { instruction: { type: "string", description: "Full instruction for Grok Bot." } },
          required: ["instruction"],
        },
      },
    });
  }
  defs.push({
    type: "function",
    function: {
      name: "send_gmail",
      description:
        "Send an email from the user's Gmail. Write the subject and body fully, in the language the user wants. Always needs the user's approval and PIN, which the system handles.",
      parameters: {
        type: "object",
        properties: { to: { type: "string" }, subject: { type: "string" }, body: { type: "string" } },
        required: ["to", "subject", "body"],
      },
    },
  });
  return defs;
}

/* ------------------------------------------------------------- planning */

function cleanFilter(raw: unknown, order: PriorityOrder): TaskFilter {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const f: TaskFilter = {};
  if (Array.isArray(o.ids)) f.ids = o.ids.filter((x): x is string => typeof x === "string").slice(0, 500);
  if (Array.isArray(o.space_ids)) f.space_ids = o.space_ids.filter((x): x is string => typeof x === "string");
  if (o.status === "open" || o.status === "done" || o.status === "all") f.status = o.status;
  // `priority` (an array) is the old spelling of `priorities`; "none" = tasks without any priority
  const anyOf = o.priorities ?? o.priority;
  if (Array.isArray(anyOf)) {
    const wantsNone = anyOf.some((x) => typeof x === "string" && ["none", "ללא", "בלי"].includes(x.trim().toLowerCase()));
    const ids = cleanPriorityRefs(anyOf, order);
    if (wantsNone) ids.push("none");
    if (ids.length) f.priorities = ids;
  }
  if (Array.isArray(o.priorities_all)) {
    const ids = cleanPriorityRefs(o.priorities_all, order);
    if (ids.length) f.priorities_all = ids;
  }
  for (const k of ["due_before", "due_after", "due_on"] as const) if (isDateStr(o[k])) f[k] = o[k] as string;
  if (typeof o.has_due === "boolean") f.has_due = o.has_due;
  if (typeof o.repeating === "boolean") f.repeating = o.repeating;
  if (typeof o.text === "string" && o.text.trim()) f.text = o.text.trim().slice(0, 200);
  if (typeof o.label === "string" && o.label.trim()) f.label = o.label.trim().slice(0, 40);
  return f;
}

/** "משימה אחת" / "3 משימות" */
const tasksOf = (n: number) => (n === 1 ? "משימה אחת" : `${n} משימות`);

function resolveSpace(ref: unknown, ctx: AgentCtx): Space | string {
  const names = ctx.spaces.map((s) => s.name).join(", ");
  if (typeof ref !== "string" || !ref.trim()) {
    if (ctx.spaces.length === 1) return ctx.spaces[0];
    // Botti cannot answer a question: no space given = the catch-all one
    if (ctx.source === "grok") return ctx.spaces.find((s) => s.name === "שונות") ?? ctx.spaces[0];
    return `לא צוין מרחב. המרחבים הזמינים: ${names}`;
  }
  const r = ref.trim();
  const byId = ctx.spaces.find((s) => s.id === r);
  if (byId) return byId;
  const exact = ctx.spaces.find((s) => s.name === r);
  if (exact) return exact;
  const fuzzy = ctx.spaces.filter((s) => s.name.includes(r) || r.includes(s.name));
  if (fuzzy.length === 1) return fuzzy[0];
  return `המרחב "${r}" לא נמצא בהיקף הנבחר. המרחבים הזמינים: ${names}`;
}

function describePatch(patch: TaskPatch, ctx: AgentCtx): string {
  const parts: string[] = [];
  if (patch.done === true) parts.push("סימון כבוצע");
  if (patch.done === false) parts.push("החזרה לפתוחות");
  const nameOf = (id: string) => ctx.order.byId.get(id)?.name ?? id;
  if (patch.priorities) parts.push(patch.priorities.length ? `עדיפויות: ${patch.priorities.map(nameOf).join(", ")}` : "הסרת כל העדיפויות");
  if (patch.add_priorities?.length) parts.push(`הוספת עדיפות ${patch.add_priorities.map(nameOf).join(", ")}`);
  if (patch.remove_priorities?.length) parts.push(`הסרת עדיפות ${patch.remove_priorities.map(nameOf).join(", ")}`);
  if (patch.due_date === null) parts.push("הסרת תאריך יעד");
  else if (patch.due_date) parts.push(`תאריך יעד ${patch.due_date}`);
  if (patch.space_id) parts.push(`העברה ל${ctx.spaces.find((s) => s.id === patch.space_id)?.name ?? "מרחב אחר"}`);
  if (patch.title) parts.push("שינוי כותרת");
  if (patch.note !== undefined) parts.push("שינוי הערה");
  if (patch.repeat !== undefined) parts.push(patch.repeat ? "הגדרת חזרה" : "ביטול חזרה");
  if (patch.labels) parts.push("שינוי תגיות");
  return parts.join(", ");
}

const preview = (titles: string[]) => titles.slice(0, 6).map((t) => (t.length > 60 ? `${t.slice(0, 57)}…` : t));

async function plan(name: string, args: Record<string, unknown>, ctx: AgentCtx): Promise<Plan | { error: string } | { result: unknown }> {
  const spaceIds = ctx.spaces.map((s) => s.id);
  const spaceNames = new Map(ctx.spaces.map((s) => [s.id, s.name]));

  switch (name) {
    case "read_tasks": {
      const limit = Math.min(100, Math.max(1, Math.floor(Number(args.limit)) || 50));
      const filter = cleanFilter(args.filter, ctx.order);
      const found = await loadTasks(spaceIds, filter, ctx.today, 2000, ctx.order);
      // one day = the order the user sees on the board (hand-placed ones where they put them)
      const all = filter.due_on ? ctx.order.orderDay(found) : found;
      return { result: { total_matching: all.length, shown: Math.min(all.length, limit), tasks: all.slice(0, limit).map((t) => toView(t, spaceNames, ctx.order)) } };
    }
    case "arrange_tasks": {
      const mode = args.mode === "custom" ? "custom" : args.mode === "by_priority" ? "by_priority" : null;
      if (!mode) return { error: "mode חייב להיות by_priority או custom" };
      if (mode === "custom") {
        const wanted = Array.isArray(args.ordered_ids) ? [...new Set(args.ordered_ids.filter((x): x is string => typeof x === "string"))].slice(0, 200) : [];
        if (!wanted.length) return { error: "חסרה רשימת משימות לסידור (ordered_ids)" };
        const inScope = new Set((await loadTasks(spaceIds, { ids: wanted, status: "open" }, ctx.today, 2000, ctx.order)).map((t) => t.id));
        const ids = wanted.filter((id) => inScope.has(id));
        if (!ids.length) return { error: "לא נמצאו משימות פתוחות מתאימות בהיקף הנבחר" };
        return { payload: { tool: "arrange_tasks", mode, ids }, count: ids.length, summary: `לסדר ${tasksOf(ids.length)}`, preview: [], requiresPin: false, needsConfirm: false };
      }
      const tasks = await loadTasks(spaceIds, { ...cleanFilter(args.filter, ctx.order), status: "open" }, ctx.today, 2000, ctx.order);
      const handPlaced = tasks.filter((t) => t.sort >= MANUAL_BASE);
      if (!handPlaced.length) return { result: { arranged: 0, note: "כל המשימות כבר מסודרות לפי הרמזור" } };
      return {
        payload: { tool: "arrange_tasks", mode, ids: handPlaced.map((t) => t.id) },
        count: handPlaced.length,
        summary: `לסדר ${tasksOf(handPlaced.length)} לפי הרמזור`,
        preview: [],
        requiresPin: false,
        needsConfirm: false,
      };
    }
    case "search_notes": {
      if (ctx.source === "grok") return { error: "search_notes is not available here" };
      const q = typeof args.query === "string" ? args.query.trim().slice(0, 200) : "";
      if (!q) return { error: "query is required" };
      const limit = Math.min(20, Math.max(1, Math.floor(Number(args.limit)) || 10));
      const matches = searchNotes(await loadNotesInScope(spaceIds, true), q, limit);
      return {
        result: {
          shown: matches.length,
          notes: matches.map((m) => ({
            title: m.title,
            where: spaceNames.get(m.space_id) ?? (m.space_id === "thoughts" || m.space_id === "thoughts-page" ? "הגיגים" : "דשבורד"),
            excerpt: m.excerpt,
            last_edit: new Date(m.updated_at).toISOString().slice(0, 10),
          })),
        },
      };
    }
    case "summarize_tasks": {
      const f = cleanFilter(args.filter, ctx.order);
      const all = await loadTasks(spaceIds, { ...f, status: "open" }, ctx.today, 2000, ctx.order);
      return { result: { scope: ctx.spaces.map((s) => s.name), today: ctx.today, ...summarize(all, ctx.spaces, ctx.today, ctx.order) } };
    }
    case "add_tasks": {
      const raw = Array.isArray(args.tasks) ? args.tasks.slice(0, 50) : [];
      if (!raw.length) return { error: "לא התקבלו משימות להוספה" };
      const tasks: NewTaskInput[] = [];
      for (const item of raw as Record<string, unknown>[]) {
        const title = typeof item.title === "string" ? item.title.trim().slice(0, 500) : "";
        if (!title) return { error: "לכל משימה צריכה להיות כותרת" };
        const space = resolveSpace(item.space, ctx);
        if (typeof space === "string") return { error: space };
        const repeat = item.repeat ? normalizeRepeat(item.repeat) : null;
        tasks.push({
          space_id: space.id,
          title,
          priorities: cleanPriorityRefs(item.priorities ?? item.priority, ctx.order),
          status: "todo" as Status,
          due_date: isDateStr(item.due_date) ? item.due_date : null,
          note: typeof item.note === "string" ? item.note.slice(0, 20_000) : "",
          subtasks: Array.isArray(item.subtasks)
            ? item.subtasks.filter((s): s is string => typeof s === "string" && s.trim() !== "").map((s) => s.trim().slice(0, 300)).slice(0, 30)
            : [],
          labels: [
            ...(Array.isArray(item.labels) ? item.labels.filter((l): l is string => typeof l === "string").slice(0, 10) : []),
            ...(ctx.source === "grok" ? ["בוטי"] : []),
          ],
          repeat,
        });
      }
      return {
        payload: { tool: "add_tasks", tasks },
        count: tasks.length,
        summary: `להוסיף ${tasksOf(tasks.length)}`,
        preview: preview(tasks.map((t) => t.title)),
        requiresPin: false,
        needsConfirm: tasks.length > (ctx.source === "grok" ? GROK_AUTO_ADD : CONFIRM_OVER),
      };
    }
    case "update_tasks": {
      const patch = cleanPatch(args.patch, ctx.order);
      const rawPatch = (args.patch && typeof args.patch === "object" ? args.patch : {}) as Record<string, unknown>;
      if (typeof rawPatch.space === "string") {
        const s = resolveSpace(rawPatch.space, ctx);
        if (typeof s === "string") return { error: s };
        patch.space_id = s.id;
      } else if (patch.space_id && !spaceIds.includes(patch.space_id)) {
        return { error: "המרחב המבוקש מחוץ להיקף שנבחר" };
      }
      if (!Object.keys(patch).length) return { error: "לא צוין מה לשנות" };
      const filter = cleanFilter(args.filter, ctx.order);
      if (!filter.status && patch.done === false) filter.status = "done";
      const tasks = await loadTasks(spaceIds, filter, ctx.today, 2000, ctx.order);
      if (!tasks.length) return { result: { updated: 0, note: "לא נמצאו משימות מתאימות" } };
      return {
        payload: { tool: "update_tasks", ids: tasks.map((t) => t.id), patch },
        count: tasks.length,
        summary: `לעדכן ${tasksOf(tasks.length)}: ${describePatch(patch, ctx)}`,
        preview: preview(tasks.map((t) => t.title)),
        requiresPin: false,
        needsConfirm: tasks.length > CONFIRM_OVER,
      };
    }
    case "delete_tasks": {
      const filter = cleanFilter(args.filter, ctx.order);
      if (!Object.keys(filter).length) return { error: "מחיקה דורשת סינון מפורש של המשימות" };
      if (!filter.status) filter.status = "all";
      const tasks = await loadTasks(spaceIds, filter, ctx.today, 2000, ctx.order);
      if (!tasks.length) return { result: { deleted: 0, note: "לא נמצאו משימות מתאימות" } };
      return {
        payload: { tool: "delete_tasks", ids: tasks.map((t) => t.id) },
        count: tasks.length,
        summary: `למחוק ${tasksOf(tasks.length)} לצמיתות`,
        preview: preview(tasks.map((t) => t.title)),
        requiresPin: false,
        needsConfirm: true,
      };
    }
    case "send_gmail": {
      const to = typeof args.to === "string" ? args.to.trim() : "";
      const subject = typeof args.subject === "string" ? args.subject.trim().slice(0, 300) : "";
      const body = typeof args.body === "string" ? args.body.slice(0, 20_000) : "";
      if (!isEmail(to)) return { error: "כתובת המייל לא תקינה" };
      if (!subject || !body) return { error: "חסרים נושא או תוכן" };
      if (!(await gmailConnected())) return { error: "Gmail עוד לא מחובר. צריך לחבר אותו קודם (בהגדרות החיבורים בצ'אט)." };
      return {
        payload: { tool: "send_gmail", to, subject, body },
        count: 1,
        summary: `לשלוח מייל אל ${to}`,
        preview: [`נושא: ${subject}`, body.length > 160 ? `${body.slice(0, 157)}…` : body],
        requiresPin: true,
        needsConfirm: true,
      };
    }
    case "delegate_to_grok": {
      if (ctx.source === "grok") return { error: "בוטי לא יכול להפעיל את בוטי" };
      const instruction = typeof args.instruction === "string" ? args.instruction.trim().slice(0, 4000) : "";
      if (!instruction) return { error: "חסרה הוראה" };
      if (!grokConfigured()) return { error: "החיבור ל-Grok Bot עוד לא הוגדר." };
      return {
        payload: { tool: "delegate_to_grok", instruction },
        count: 1,
        summary: "להפעיל את Grok Bot",
        preview: [instruction.length > 200 ? `${instruction.slice(0, 197)}…` : instruction],
        requiresPin: true,
        needsConfirm: true,
      };
    }
    default:
      return { error: `כלי לא מוכר: ${name}` };
  }
}

/* ------------------------------------------------------------ performing */

export async function perform(payload: Payload, ctx: AgentCtx): Promise<{ message: string; result: unknown; changed: boolean }> {
  switch (payload.tool) {
    case "add_tasks": {
      const allowed = new Set(ctx.spaces.map((s) => s.id));
      const items = payload.tasks.filter((t) => allowed.has(t.space_id));
      const n = await insertTasks(items, ctx.today);
      return { message: (n === 1 ? "נוספה משימה אחת" : `נוספו ${n} משימות`), result: { added: n, titles: items.map((t) => t.title) }, changed: n > 0 };
    }
    case "update_tasks": {
      // re-check scope: the stored ids must still be inside the selected spaces
      const inScope = await loadTasks(ctx.spaces.map((s) => s.id), { ids: payload.ids, status: "all" }, ctx.today, 2000, ctx.order);
      const r = await updateTasks(inScope.map((t) => t.id), payload.patch, ctx.today);
      const extra = r.advanced ? ` (${r.advanced} חוזרות עברו למועד הבא)` : "";
      return { message: `${r.updated === 1 ? "עודכנה משימה אחת" : `עודכנו ${r.updated} משימות`}${extra}`, result: r, changed: r.updated > 0 };
    }
    case "delete_tasks": {
      const inScope = await loadTasks(ctx.spaces.map((s) => s.id), { ids: payload.ids, status: "all" }, ctx.today, 2000, ctx.order);
      const n = await deleteTasks(inScope.map((t) => t.id));
      return { message: (n === 1 ? "נמחקה משימה אחת" : `נמחקו ${n} משימות`), result: { deleted: n }, changed: n > 0 };
    }
    case "arrange_tasks": {
      const allowed = new Set((await loadTasks(ctx.spaces.map((s) => s.id), { ids: payload.ids, status: "open" }, ctx.today, 2000, ctx.order)).map((t) => t.id));
      const n = await arrangeTasks(payload.ids.filter((id) => allowed.has(id)), payload.mode);
      return {
        message: payload.mode === "custom" ? `סודרו ${n} משימות` : `${n} משימות חזרו לסדר הרמזור`,
        result: { arranged: n },
        changed: n > 0,
      };
    }
    case "send_gmail": {
      await sendGmail(payload);
      return { message: `המייל נשלח אל ${payload.to}`, result: { sent: true, to: payload.to }, changed: false };
    }
    case "delegate_to_grok": {
      const r = await delegateToGrok(payload.instruction);
      if (!r.ok) throw new Error("Grok Bot לא קיבל את ההוראה. בדוק את החיבור.");
      await addInboxItem({ direction: "out", text: payload.instruction }).catch((e) => console.error("inbox write failed", e));
      return {
        message: "ההוראה נשלחה ל-Grok Bot. התוצאה תופיע בצ'אט שלו.",
        result: { sent: true, note: "Grok Bot received the instruction; its result appears in its own chat" },
        changed: false,
      };
    }
  }
}

/* ---------------------------------------------------------------- entry */

/** Runs one model tool call. Risky calls are parked in agent_pending and wait for the user's OK. */
export async function runTool(name: string, rawArgs: string, ctx: AgentCtx): Promise<Outcome> {
  let args: Record<string, unknown> = {};
  try {
    args = rawArgs ? (JSON.parse(rawArgs) as Record<string, unknown>) : {};
  } catch {
    return { kind: "result", result: { error: "הארגומנטים לא JSON תקין" }, changed: false };
  }
  let planned;
  try {
    planned = await plan(name, args, ctx);
  } catch (e) {
    console.error("tool plan failed", name, e);
    return { kind: "result", result: { error: "שגיאה פנימית בכלי" }, changed: false };
  }
  if ("error" in planned) return { kind: "result", result: { error: planned.error }, changed: false };
  if ("result" in planned) return { kind: "result", result: planned.result, changed: false };

  // Botti may only add tasks by itself; everything else it asks for waits for the user, with the PIN
  if (ctx.source === "grok" && !(planned.payload.tool === "add_tasks" && !planned.needsConfirm)) {
    planned = { ...planned, needsConfirm: true, requiresPin: true };
  }

  if (planned.needsConfirm) {
    const id = randomUUID();
    await query("INSERT INTO agent_pending (id, created_at, payload) VALUES ($1, $2, $3::jsonb)", [
      id,
      Date.now(),
      JSON.stringify({ payload: planned.payload, today: ctx.today, spaceIds: ctx.spaces.map((s) => s.id), summary: planned.summary, count: planned.count, preview: planned.preview, requiresPin: planned.requiresPin, ...(ctx.source === "grok" ? { ttlMs: GROK_PENDING_TTL_MS, source: "grok" } : {}) }),
    ]);
    return {
      kind: "pending",
      pending: { id, tool: planned.payload.tool, summary: planned.summary, count: planned.count, preview: planned.preview, requiresPin: planned.requiresPin },
    };
  }
  try {
    const out = await perform(planned.payload, ctx);
    return { kind: "result", result: { ok: true, message: out.message, ...((out.result as object) ?? {}) }, changed: out.changed };
  } catch (e) {
    console.error("tool perform failed", name, e);
    return { kind: "result", result: { error: e instanceof Error ? e.message : "הפעולה נכשלה" }, changed: false };
  }
}
