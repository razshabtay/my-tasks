"use client";

import { useMemo } from "react";
import { PRIORITIES, compareTasks } from "@/lib/priority";
import { activeSpaces, getSetting, setSetting, useAppState } from "@/lib/store";
import { TaskRow } from "./TaskRow";
import { cn, useUI } from "./ui";

const SETTING = "dashboardSpaces";

export function Dashboard() {
  const app = useAppState();
  const { today, openEditor } = useUI();
  const spaces = activeSpaces(app);
  const saved = getSetting<string[] | null>(SETTING, null);
  // null = never chosen = everything
  const selected = useMemo(
    () => new Set((saved ?? spaces.map((s) => s.id)).filter((id) => spaces.some((s) => s.id === id))),
    [saved, spaces],
  );

  const open = useMemo(
    () => app.tasks.filter((t) => !t.deleted && !t.done && selected.has(t.space_id)).sort(compareTasks),
    [app.tasks, selected],
  );
  const overdue = open.filter((t) => t.due_date && t.due_date < today).length;
  const dueToday = open.filter((t) => t.due_date === today).length;

  function toggle(id: string) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSetting(SETTING, [...next]);
  }

  return (
    <div>
      <div className="mb-4 flex items-center gap-3">
        <h1 className="flex-1 text-2xl font-bold text-slate-900">דשבורד</h1>
        <button
          type="button"
          onClick={() => openEditor({ kind: "task-new", spaceId: [...selected][0] })}
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white shadow-sm active:scale-95"
        >
          + משימה חדשה
        </button>
      </div>

      <div className="mb-2 text-xs font-medium text-slate-500">אילו מרחבים להציג</div>
      <div className="mb-5 flex flex-wrap gap-2">
        {spaces.map((s) => {
          const on = selected.has(s.id);
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => toggle(s.id)}
              aria-pressed={on}
              className={cn(
                "inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition",
                on ? "border-transparent text-white" : "border-slate-300 bg-white text-slate-500",
              )}
              style={on ? { background: s.color } : undefined}
            >
              <span className="h-2 w-2 rounded-full" style={{ background: on ? "white" : s.color }} />
              {s.name}
            </button>
          );
        })}
      </div>

      <div className="mb-6 grid grid-cols-3 gap-2 text-center">
        <Stat label="באיחור" value={overdue} tone="text-red-600" />
        <Stat label="להיום" value={dueToday} tone="text-emerald-700" />
        <Stat label="פתוחות" value={open.length} tone="text-slate-900" />
      </div>

      {open.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-slate-500">
          אין משימות פתוחות במרחבים שנבחרו.
        </div>
      ) : (
        <div className="space-y-6">
          {PRIORITIES.map((p) => {
            const list = open.filter((t) => t.priority === p.key);
            if (!list.length) return null;
            return (
              <section key={p.key}>
                <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-700">
                  <span className="h-3 w-3 rounded-full" style={{ background: p.color }} />
                  {p.long}
                  <span className="font-normal text-slate-400">· {list.length}</span>
                </h2>
                <div className="space-y-2">
                  {list.map((t) => (
                    <TaskRow key={t.id} task={t} showSpace />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white py-3">
      <div className={cn("text-2xl font-bold", tone)}>{value}</div>
      <div className="text-xs text-slate-500">{label}</div>
    </div>
  );
}
