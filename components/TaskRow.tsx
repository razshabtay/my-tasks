"use client";

import { formatDue } from "@/lib/dates";
import { NO_PRIORITY_COLOR } from "@/lib/priority";
import { describeRepeat } from "@/lib/recurrence";
import { restoreTask, toggleComplete, updateTask, useAppState, usePriorities } from "@/lib/store";
import type { Task } from "@/lib/types";
import { cn, useUI } from "./ui";

const TONE: Record<string, string> = {
  past: "text-slate-500 bg-slate-100",
  today: "text-emerald-700 bg-emerald-50",
  soon: "text-slate-700 bg-slate-100",
  future: "text-slate-500 bg-slate-100",
};

export function TaskRow({
  task,
  showSpace = false,
  compact = false,
  showDue = true,
}: {
  task: Task;
  showSpace?: boolean;
  /** narrow card for the day board: no status button, a priority bar instead of long labels */
  compact?: boolean;
  /** compact only: show the due-date pill (the board column already says the day) */
  showDue?: boolean;
}) {
  const { today, toast, openEditor } = useUI();
  const app = useAppState();
  const order = usePriorities();
  // the ring has the colour of the priority that decides where the task sorts; every priority gets its own dot / bar
  const ringColor = order.effective(task.priorities)?.color ?? NO_PRIORITY_COLOR;
  const prios = task.priorities.flatMap((id) => order.byId.get(id) ?? []);
  const space = showSpace ? app.spaces.find((s) => s.id === task.space_id) : undefined;
  const photos = app.attachments.filter((a) => a.task_id === task.id && !a.deleted).length;

  function onCheck() {
    const res = toggleComplete(task.id, today);
    if (!res) return;
    if (res.kind === "advanced") {
      toast(`בוצע · הבאה: ${formatDue(res.next, today).text}`, { label: "ביטול", run: () => restoreTask(res.before) });
    } else if (res.kind === "deleted") {
      toast("המשימה נמחקה", { label: "ביטול", run: () => restoreTask(res.before) });
    } else {
      toast("סומנה כבוצעה", { label: "ביטול", run: () => restoreTask(res.before) });
    }
  }

  const due = task.due_date ? formatDue(task.due_date, today) : null;

  if (compact) {
    return (
      <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-2 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <button
          type="button"
          onClick={onCheck}
          aria-label="סמן כבוצע"
          title="סמן כבוצע"
          className="mt-0.5 h-5 w-5 shrink-0 rounded-full border-2 transition active:scale-90"
          style={{ borderColor: ringColor }}
        />
        <button type="button" onClick={() => openEditor({ kind: "task-edit", id: task.id })} className="min-w-0 flex-1 text-start">
          <div className="break-words text-[14px] leading-snug text-slate-900">{task.title}</div>
          <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-slate-500">
            {space && (
              <span className="inline-flex min-w-0 items-center gap-1">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: space.color }} />
                <span className="truncate">{space.name}</span>
              </span>
            )}
            {showDue && due && !task.done && (
              <span className={cn("rounded-full px-1.5 py-px", TONE[due.tone])}>{due.text}</span>
            )}
            {task.status === "doing" && <span className="rounded-full bg-amber-100 px-1.5 py-px text-amber-800">בביצוע</span>}
            {task.repeat && (
              <span className="text-indigo-600" title={describeRepeat(task.repeat, task.due_date, today)}>
                ↻
              </span>
            )}
            {task.note && <span className="text-slate-400">≡</span>}
            {photos > 0 && <span>📎 {photos}</span>}
            <span className="ms-auto flex shrink-0 items-center gap-0.5" aria-hidden>
              {(prios.length ? prios.map((d) => d.color) : [NO_PRIORITY_COLOR]).map((c, i) => (
                <span key={i} className="h-1 w-4 rounded-full" style={{ background: c }} />
              ))}
            </span>
          </div>
        </button>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "group flex items-start gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5 shadow-[0_1px_0_rgba(0,0,0,0.02)]",
        task.done && "bg-slate-50",
      )}
    >
      <button
        type="button"
        onClick={onCheck}
        aria-label={task.done ? "מחק משימה" : "סמן כבוצע"}
        title={task.done ? "לחיצה נוספת מוחקת את המשימה" : "סמן כבוצע"}
        className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition active:scale-90"
        style={{
          borderColor: task.done ? "#cbd5e1" : ringColor,
          background: task.done ? "#cbd5e1" : "transparent",
        }}
      >
        {task.done && (
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        )}
      </button>

      <button type="button" onClick={() => openEditor({ kind: "task-edit", id: task.id })} className="min-w-0 flex-1 text-start">
        <div className={cn("break-words text-[15px] leading-snug", task.done ? "text-slate-400 line-through" : "text-slate-900")}>
          {task.title}
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
          {space && (
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">
              <span className="h-2 w-2 rounded-full" style={{ background: space.color }} />
              {space.name}
            </span>
          )}
          {due && !task.done && <span className={cn("rounded-full px-2 py-0.5", TONE[due.tone])}>{due.text}</span>}
          {task.repeat && (
            <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-indigo-700" title={describeRepeat(task.repeat, task.due_date, today)}>
              ↻ {describeRepeat(task.repeat, task.due_date, today)}
            </span>
          )}
          {prios.length > 1 &&
            prios.map((d) => <span key={d.id} className="h-2.5 w-2.5 rounded-full" style={{ background: d.color }} title={d.name} />)}
          {photos > 0 && <span className="text-slate-500">📎 {photos}</span>}
          {task.note && !task.done && <span className="text-slate-400">≡</span>}
          {task.labels.map((l) => (
            <span key={l} className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-500">
              #{l}
            </span>
          ))}
        </div>
      </button>

      {!task.done && (
        <button
          type="button"
          onClick={() => updateTask(task.id, { status: task.status === "doing" ? "todo" : "doing" })}
          className={cn(
            "mt-0.5 shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-medium transition",
            task.status === "doing"
              ? "border-amber-300 bg-amber-100 text-amber-800"
              : "border-slate-200 bg-white text-slate-500",
          )}
          title="לחיצה מחליפה בין 'טרם התחיל' ל'בביצוע'"
        >
          {task.status === "doing" ? "בביצוע" : "טרם התחיל"}
        </button>
      )}
    </div>
  );
}
