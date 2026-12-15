"use client";

import { useEffect, useRef, useState, type MutableRefObject } from "react";
import { addDays, formatDue } from "@/lib/dates";
import { avoidAutoKeyboard } from "@/lib/device";
import { newTaskDefaults, quickPriorities } from "@/lib/newTask";
import { describeRepeat, followDueChange } from "@/lib/recurrence";
import {
  activeSpaces,
  attachmentsOf,
  createTask,
  deleteAttachment,
  deleteTask,
  restoreTask,
  toggleComplete,
  updateTask,
  useAppState,
  usePriorities,
} from "@/lib/store";
import type { Priority, Repeat, Subtask } from "@/lib/types";
import { PENDING_TITLE } from "@/lib/voice";
import { Attachments } from "./Attachments";
import { Field, Modal } from "./Modal";
import { PrioritySheet } from "./PrioritySheet";
import { RepeatPicker } from "./RepeatPicker";
import { SubtaskList } from "./SubtaskList";
import { TaskBotti } from "./TaskBotti";
import { VoiceButton } from "./VoiceButton";
import { cn, useUI, type EditorTarget } from "./ui";

type Target = Extract<EditorTarget, { kind: "task-new" } | { kind: "task-edit" }>;

/** Writes the checklist of an existing task to the store when it changed (empty lines are dropped). */
function persistSubtasks(id: string | undefined, dirty: MutableRefObject<boolean>, list: MutableRefObject<Subtask[]>) {
  if (!id || !dirty.current) return;
  dirty.current = false;
  updateTask(id, { subtasks: list.current.filter((s) => s.title.trim()) });
}

export function TaskSheet({ target }: { target: Target }) {
  const app = useAppState();
  const { today, closeEditor, toast } = useUI();
  const existing = target.kind === "task-edit" ? app.tasks.find((t) => t.id === target.id && !t.deleted) : undefined;
  const spaces = activeSpaces(app);
  const order = usePriorities();

  // what a brand-new task starts with (yellow, and the day it is added from, today unless a column says otherwise); an existing task keeps its own
  // (a priority picked in the quick-add row before opening the sheet is carried along)
  const fresh =
    target.kind === "task-new"
      ? { ...newTaskDefaults(target.due, today), priorities: quickPriorities(target.priority, (id) => order.byId.has(id)) }
      : null;

  const [draftId] = useState(() => existing?.id ?? crypto.randomUUID());
  const [title, setTitle] = useState(existing?.title ?? (target.kind === "task-new" ? target.title : undefined) ?? "");
  const [spaceId, setSpaceId] = useState(existing?.space_id ?? (target.kind === "task-new" ? target.spaceId : undefined) ?? spaces[0]?.id ?? "");
  const [priorities, setPriorities] = useState<Priority[]>(existing?.priorities ?? fresh?.priorities ?? []);
  const [managePriorities, setManagePriorities] = useState(false);
  const [due, setDue] = useState<string | null>(existing ? existing.due_date : (fresh?.due ?? null));
  const [note, setNote] = useState(existing?.note ?? "");
  const [subs, setSubs] = useState<Subtask[]>(existing?.subtasks ?? []);
  const subsRef = useRef(subs);
  const subsDirty = useRef(false);
  const taskId = useRef(existing?.id);
  const [labels, setLabels] = useState<string[]>(existing?.labels ?? []);
  const [labelDraft, setLabelDraft] = useState("");
  const [repeat, setRepeat] = useState<Repeat | null>(existing?.repeat ?? null);
  const [voiceTitlePending, setVoiceTitlePending] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [askSubs, setAskSubs] = useState(false); // "there are unticked subtasks" is showing
  const titleRef = useRef<HTMLTextAreaElement>(null);

  // A new task opens ready to type, except on an iPhone or iPad: there the keyboard would bring up iOS's own bar (arrows and a check mark) that
  // no web page can hide, so the form opens whole and the keyboard comes only when a field is touched (the microphone button is right there).
  useEffect(() => {
    if (existing || avoidAutoKeyboard()) return;
    const el = titleRef.current;
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length); // a title carried over from a column's quick-add row: the cursor goes after it
  }, [existing]);

  // the task vanished (deleted on another device): nothing left to edit
  useEffect(() => {
    if (target.kind === "task-edit" && !existing) closeEditor();
  }, [target.kind, existing, closeEditor]);

  // An existing task keeps its checklist up to date as you tick and type, like a checklist app, without waiting for "שמור".
  useEffect(() => {
    if (!subsDirty.current || !taskId.current) return;
    const timer = setTimeout(() => persistSubtasks(taskId.current, subsDirty, subsRef), 400);
    return () => clearTimeout(timer);
  }, [subs]);
  useEffect(
    () => () => {
      persistSubtasks(taskId.current, subsDirty, subsRef);
    },
    [],
  );

  function changeSubs(next: Subtask[]) {
    subsRef.current = next;
    subsDirty.current = true;
    setSubs(next);
  }

  function reopen() {
    if (!existing) return;
    const before = existing;
    updateTask(existing.id, { done: false, done_at: null });
    closeEditor();
    toast("המשימה חזרה לרשימת הפתוחות", { label: "ביטול", run: () => restoreTask(before) });
  }

  function cancel() {
    if (target.kind === "task-new") attachmentsOf(draftId).forEach((a) => deleteAttachment(a.id));
    closeEditor();
  }

  function changeDue(next: string | null) {
    // keep a monthly "same date" rule following the due date unless it was customised
    if (repeat && due && next) setRepeat(followDueChange(repeat, due, next));
    if (next === null) setRepeat(null); // a repeating task needs a date
    setDue(next);
  }

  function changeRepeat(r: Repeat | null) {
    setRepeat(r);
    if (r && !due) setDue(today);
  }

  /** Validates and writes the form; false (with a toast) when something is missing. */
  function commitForm(subtasks: Subtask[] = subs): boolean {
    const finalTitle = title.trim() || (voiceTitlePending ? PENDING_TITLE : "");
    if (!finalTitle) {
      toast("צריך לתת למשימה כותרת");
      return false;
    }
    if (!spaceId) {
      toast("צריך לבחור מרחב");
      return false;
    }
    const values = {
      space_id: spaceId,
      title: finalTitle,
      priorities,
      due_date: due,
      note,
      subtasks: subtasks.filter((s) => s.title.trim()),
      labels,
      repeat: due ? repeat : null,
    };
    subsDirty.current = false; // saved right here with everything else
    if (existing) updateTask(existing.id, values);
    else createTask(values, draftId);
    return true;
  }

  function save() {
    if (commitForm()) closeEditor();
  }

  /** Saves what was typed, then marks the task done, the same as ticking it in the list (a repeating one moves on to its next date). */
  function markDone(tickAll = false, force = false) {
    if (!existing) return;
    if (!force && !tickAll && subs.some((x) => x.title.trim() && !x.done)) {
      setAskSubs(true);
      return;
    }
    const list = tickAll ? subs.map((x) => (x.title.trim() ? { ...x, done: true } : x)) : subs;
    if (!commitForm(list)) {
      setAskSubs(false);
      return;
    }
    const res = toggleComplete(existing.id, today);
    closeEditor();
    if (!res) return;
    if (res.kind === "advanced") toast(`בוצע · הבאה: ${formatDue(res.next, today).text}`, { label: "ביטול", run: () => restoreTask(res.before) });
    else toast("סומנה כבוצעה", { label: "ביטול", run: () => restoreTask(res.before) });
  }

  function togglePriority(id: string) {
    setPriorities((cur) => (cur.includes(id) ? cur.filter((p) => p !== id) : [...cur, id]));
  }

  function addLabel() {
    const l = labelDraft.trim().replace(/^#/, "").slice(0, 30);
    if (l && !labels.includes(l)) setLabels([...labels, l]);
    setLabelDraft("");
  }

  // the quick due-date buttons, in the order they appear; every second one is tinted (see below) so they are easy to tell apart
  const quick: Array<{ label: string; value: string | null }> = [
    { label: "היום", value: today },
    { label: "מחר", value: addDays(today, 1) },
    { label: "מחרתיים", value: addDays(today, 2) },
    { label: "בעוד שבוע", value: addDays(today, 7) },
    { label: "ללא תאריך", value: null },
  ];

  return (
    <>
    <Modal title={existing ? "עריכת משימה" : "משימה חדשה"} onClose={cancel}>
      {existing?.done && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5">
          <span className="text-sm font-medium text-emerald-800">✓ המשימה סומנה כבוצעה</span>
          <button
            type="button"
            onClick={reopen}
            className="shrink-0 rounded-lg bg-white px-3 py-2 text-sm font-semibold text-emerald-800 shadow-sm ring-1 ring-emerald-300"
          >
            ↩ החזר למשימות פתוחות
          </button>
        </div>
      )}
      <div className="mb-4 flex items-start gap-2">
        <textarea
          ref={titleRef}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              save();
            }
          }}
          rows={2}
          dir="rtl"
          placeholder="מה צריך לעשות?"
          className="min-h-[3.5rem] flex-1 resize-none rounded-xl border border-slate-300 px-3 py-2 text-[1.0625rem] outline-none focus:border-slate-500"
        />
        <VoiceButton
          label="הכתבת כותרת"
          queueTarget={{ taskId: draftId, field: "title" }}
          onQueued={() => setVoiceTitlePending(true)}
          onText={(t) => setTitle((cur) => (cur.trim() ? `${cur.trim()} ${t}` : t))}
        />
      </div>

      <Field label="מרחב">
        <div className="flex flex-wrap gap-1.5">
          {spaces.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSpaceId(s.id)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm",
                spaceId === s.id ? "border-transparent text-white" : "border-slate-300 bg-white text-slate-600",
              )}
              style={spaceId === s.id ? { background: s.color } : undefined}
            >
              <span className="h-2 w-2 rounded-full" style={{ background: spaceId === s.id ? "white" : s.color }} />
              {s.name}
            </button>
          ))}
        </div>
      </Field>

      <Field label="עדיפויות (אפשר כמה)">
        <div className="flex flex-wrap gap-1.5">
          {order.defs.map((p) => {
            const on = priorities.includes(p.id);
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => togglePriority(p.id)}
                aria-pressed={on}
                title={p.long}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm",
                  on ? "border-slate-900 bg-slate-50 font-semibold text-slate-900" : "border-slate-200 text-slate-500",
                )}
              >
                <span className="h-3.5 w-3.5 rounded-full" style={{ background: p.color }} />
                {p.name}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setManagePriorities(true)}
            className="rounded-full border border-dashed border-slate-300 px-3 py-1.5 text-sm text-slate-500"
          >
            ＋ ניהול עדיפויות
          </button>
        </div>
      </Field>

      <Field label="תאריך יעד">
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            type="date"
            value={due ?? ""}
            onChange={(e) => changeDue(e.target.value || null)}
            className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
          />
          {quick.map((q, i) => (
            <button
              key={q.label}
              type="button"
              onClick={() => changeDue(q.value)}
              className={cn(
                "rounded-full border px-3 py-1 text-sm",
                due === q.value
                  ? "border-slate-900 bg-slate-900 text-white"
                  : i % 2 === 1
                    ? "border-indigo-200 bg-indigo-50 text-indigo-700"
                    : "border-slate-300 bg-white text-slate-600",
              )}
            >
              {q.label}
            </button>
          ))}
        </div>
      </Field>

      <Field label="חזרה">
        <RepeatPicker value={due ? repeat : null} onChange={changeRepeat} due={due} today={today} />
      </Field>

      <Field label="הערות">
        <div className="flex items-start gap-2">
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            dir="rtl"
            placeholder="פרטים נוספים…"
            className="flex-1 resize-y rounded-xl border border-slate-300 px-3 py-2 text-[0.9375rem] outline-none focus:border-slate-500"
          />
          <VoiceButton
            label="הכתבת הערה"
            queueTarget={{ taskId: draftId, field: "note" }}
            onText={(t) => setNote((cur) => (cur.trim() ? `${cur.trim()}\n${t}` : t))}
          />
        </div>
      </Field>

      <Field label="תת-משימות">
        <SubtaskList items={subs} onChange={changeSubs} />
      </Field>

      <Field label="תמונות">
        <Attachments taskId={draftId} />
      </Field>

      <Field label="תגיות">
        <div className="flex flex-wrap items-center gap-1.5">
          {labels.map((l) => (
            <button
              key={l}
              type="button"
              onClick={() => setLabels(labels.filter((x) => x !== l))}
              className="rounded-full bg-slate-100 px-2.5 py-1 text-sm text-slate-600"
              title="הסר"
            >
              #{l} ✕
            </button>
          ))}
          <input
            value={labelDraft}
            onChange={(e) => setLabelDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addLabel();
              }
            }}
            onBlur={addLabel}
            placeholder="הוסף תגית"
            className="w-28 rounded-lg border border-slate-300 px-2 py-1 text-sm"
          />
        </div>
      </Field>

      {existing && (
        <TaskBotti
          task={{
            title,
            space: spaces.find((x) => x.id === spaceId)?.name,
            due,
            repeat: repeat && due ? describeRepeat(repeat, due, today) : null,
            labels,
            note,
            subtasks: subs,
          }}
        />
      )}

      <div className="sticky bottom-0 -mx-5 -mb-5 flex items-center gap-2 border-t border-slate-100 bg-white px-5 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        {askSubs ? (
          <div className="flex w-full flex-col gap-2 text-sm">
            <div className="font-medium text-slate-700">
              יש {subs.filter((x) => x.title.trim() && !x.done).length} תתי־משימות שלא סומנו. לסיים את המשימה?
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => markDone(true)} className="rounded-xl bg-emerald-600 px-4 py-2.5 font-semibold text-white">
                סמן הכול וסיים
              </button>
              <button type="button" onClick={() => markDone(false, true)} className="rounded-xl border border-slate-300 px-4 py-2.5 text-slate-700">
                סיים בכל זאת
              </button>
              <button type="button" onClick={() => setAskSubs(false)} className="rounded-xl border border-slate-300 px-4 py-2.5 text-slate-700">
                חזור
              </button>
            </div>
          </div>
        ) : (
        <>
        <button type="button" onClick={save} className="flex-1 rounded-xl bg-slate-900 py-3 font-semibold text-white">
          {existing ? "שמור" : "הוסף משימה"}
        </button>
        {existing && !existing.done && !confirmDelete && (
          <button type="button" onClick={() => markDone()} className="rounded-xl bg-emerald-600 px-4 py-3 font-semibold text-white">
            ✓ בוצע
          </button>
        )}
        {/* always in reach, however far down the sheet is scrolled (the ✕ at the top scrolls away): look at a task and close it, without saving */}
        {!confirmDelete && (
          <button type="button" onClick={cancel} className="rounded-xl border border-slate-300 px-4 py-3 text-slate-700">
            {existing ? "סגור" : "ביטול"}
          </button>
        )}
        {existing &&
          (confirmDelete ? (
            <div className="flex items-center gap-1.5 text-sm">
              <span className="text-slate-500">למחוק?</span>
              <button
                type="button"
                onClick={() => {
                  const gone = deleteTask(existing.id);
                  closeEditor();
                  if (gone) toast("המשימה נמחקה", { label: "ביטול", run: () => restoreTask(gone) });
                }}
                className="rounded-lg bg-red-600 px-3 py-2 text-white"
              >
                כן
              </button>
              <button type="button" onClick={() => setConfirmDelete(false)} className="rounded-lg border border-slate-300 px-3 py-2">
                לא
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirmDelete(true)} className="rounded-xl border border-red-200 px-4 py-3 text-red-600">
              מחק
            </button>
          ))}
        </>
        )}
      </div>
    </Modal>
    {managePriorities && <PrioritySheet stacked onClose={() => setManagePriorities(false)} />}
    </>
  );
}
