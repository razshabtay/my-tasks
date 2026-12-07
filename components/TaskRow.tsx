"use client";

import { useRef, useState, type MouseEvent } from "react";
import { formatDue } from "@/lib/dates";
import { CHECK_MS, burst, celebrate, collapseCard, reduceMotion } from "@/lib/motion";
import { NO_PRIORITY_COLOR } from "@/lib/priority";
import { describeRepeat } from "@/lib/recurrence";
import { restoreTask, toggleComplete, useAppState, usePriorities } from "@/lib/store";
import { subtaskProgress } from "@/lib/subtasks";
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
  /** narrow card for the day board: a priority bar instead of long labels */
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
  const steps = subtaskProgress(task.subtasks);
  const stepsLabel = steps ? `${steps.done}/${steps.total}` : "";

  // ticking plays a short show first (the circle pops, the check mark draws, confetti, the card squeezes away) and only then changes the data
  const [checking, setChecking] = useState(false);
  const [askDelete, setAskDelete] = useState(false); // a ticked task: "delete it?" is showing
  const asking = askDelete && task.done;
  const busy = useRef(false);
  const card = useRef<HTMLDivElement>(null);

  function commit(clearsToday: boolean) {
    const res = toggleComplete(task.id, today);
    if (!res) return;
    if (res.kind === "advanced") {
      toast(`בוצע · הבאה: ${formatDue(res.next, today).text}`, { label: "ביטול", run: () => restoreTask(res.before) });
    } else if (res.kind === "deleted") {
      toast("המשימה נמחקה", { label: "ביטול", run: () => restoreTask(res.before) });
    } else {
      toast("סומנה כבוצעה", { label: "ביטול", run: () => restoreTask(res.before) });
    }
    if (clearsToday && res.kind !== "deleted") celebrate();
  }

  function onCheck(e: MouseEvent<HTMLButtonElement>) {
    if (busy.current) return;
    if (reduceMotion()) {
      commit(false);
      return;
    }
    busy.current = true;
    // the card leaves the screen when the task is done (every card on the board, or a ticked-off one that is being deleted)
    const leaves = compact || task.done;
    // the last open task of the day: finishing it clears the day
    const clearsToday =
      !task.done && task.due_date === today && !app.tasks.some((t) => t.id !== task.id && !t.deleted && !t.done && t.due_date === today);
    const rect = e.currentTarget.getBoundingClientRect();
    setChecking(true);
    if (!task.done) burst(rect.left + rect.width / 2, rect.top + rect.height / 2, ringColor);
    const el = card.current;
    const undo = leaves && el ? collapseCard(el, el.closest<HTMLElement>("[data-slot]"), CHECK_MS) : () => {};
    // not cleared when the card goes away mid-show: the tick must still be saved
    window.setTimeout(() => {
      commit(clearsToday);
      undo();
      busy.current = false;
      setChecking(false);
    }, CHECK_MS);
  }

  const due = task.due_date ? formatDue(task.due_date, today) : null;

  if (compact) {
    return (
      <div
        ref={card}
        className="flex items-start gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-2 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
      >
        <button
          type="button"
          onClick={onCheck}
          aria-label="סמן כבוצע"
          title="סמן כבוצע"
          className={cn("mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2", checking && "fx-circle-pop")}
          style={{ borderColor: ringColor, background: checking ? ringColor : "transparent" }}
        >
          {checking && <Tick size={11} className="fx-tick" />}
        </button>
        <button type="button" onClick={() => openEditor({ kind: "task-edit", id: task.id })} className="no-press min-w-0 flex-1 text-start">
          <div className="break-words text-[0.875rem] leading-snug text-slate-900">{task.title}</div>
          <div className="mt-1.5 flex items-center gap-1.5 text-[0.6875rem] text-slate-500">
            {space && (
              <span className="inline-flex min-w-0 items-center gap-1">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: space.color }} />
                <span className="truncate">{space.name}</span>
              </span>
            )}
            {showDue && due && !task.done && (
              <span className={cn("rounded-full px-1.5 py-px", TONE[due.tone])}>{due.text}</span>
            )}
            {task.repeat && (
              <span className="text-indigo-600" title={describeRepeat(task.repeat, task.due_date, today)}>
                ↻
              </span>
            )}
            {task.note && <span className="text-slate-400">≡</span>}
            {steps && (
              <span className={steps.done === steps.total ? "text-emerald-600" : "text-slate-500"} title="תת-משימות שהושלמו">
                ☑ {stepsLabel}
              </span>
            )}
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

  const fresh = checking && !task.done; // being ticked right now (a done task is only being deleted)
  return (
    <div
      ref={card}
      className={cn(
        "group flex items-start gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5 shadow-[0_1px_0_rgba(0,0,0,0.02)]",
        task.done && "bg-slate-50",
      )}
    >
      <button
        type="button"
        // a ticked task: the circle asks "delete?" first; only the red "yes" deletes
        onClick={task.done ? () => setAskDelete((a) => !a) : onCheck}
        aria-label={task.done ? "מחק משימה" : "סמן כבוצע"}
        title={task.done ? "מחיקת המשימה (יבוקש אישור)" : "סמן כבוצע"}
        className={cn("mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2", fresh && "fx-circle-pop")}
        style={{
          borderColor: task.done ? "#cbd5e1" : ringColor,
          background: task.done ? "#cbd5e1" : fresh ? ringColor : "transparent",
        }}
      >
        {(task.done || fresh) && <Tick size={14} className={fresh ? "fx-tick" : undefined} />}
      </button>

      {asking && (
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-sm">
          <span className="text-slate-600">למחוק את המשימה?</span>
          <button type="button" onClick={onCheck} className="rounded-lg bg-red-600 px-3 py-1.5 font-medium text-white">
            כן, מחק
          </button>
          <button type="button" onClick={() => setAskDelete(false)} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-slate-700">
            לא
          </button>
        </div>
      )}
      <button
        type="button"
        onClick={() => openEditor({ kind: "task-edit", id: task.id })}
        className={cn("no-press min-w-0 flex-1 text-start", asking && "hidden")}
      >
        <div className={cn("break-words text-[0.9375rem] leading-snug", task.done ? "text-slate-400 line-through" : "text-slate-900")}>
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
          {steps && (
            <span
              className={cn("rounded-full px-2 py-0.5", steps.done === steps.total ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600")}
              title="תת-משימות שהושלמו"
            >
              ☑ {stepsLabel}
            </span>
          )}
          {photos > 0 && <span className="text-slate-500">📎 {photos}</span>}
          {task.note && !task.done && <span className="text-slate-400">≡</span>}
          {task.labels.map((l) => (
            <span key={l} className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-500">
              #{l}
            </span>
          ))}
        </div>
      </button>
    </div>
  );
}

/** the white check mark inside the circle; with the `fx-tick` class it draws itself (the path is 1 long for the dash trick) */
function Tick({ size, className }: { size: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="white"
      strokeWidth="3.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M5 12.5l4.5 4.5L19 7.5" pathLength={1} />
    </svg>
  );
}
