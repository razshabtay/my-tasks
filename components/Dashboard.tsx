"use client";

import { useMemo } from "react";
import { DAY_LONG, addDays, formatShort, weekday } from "@/lib/dates";
import { compareInDay, compareTasks } from "@/lib/priority";
import { activeSpaces, getSetting, setSetting, useAppState } from "@/lib/store";
import { DayBoard, type Column } from "./DayBoard";
import { cn, useUI } from "./ui";

const SETTING = "dashboardSpaces";
const DAYS_SETTING = "dashboardDays";
const DAY_OPTIONS = [7, 10] as const;

export function Dashboard() {
  const app = useAppState();
  const { today, openEditor } = useUI();
  const spaces = activeSpaces(app);
  const saved = getSetting<string[] | null>(SETTING, null);
  const savedDays = getSetting<number>(DAYS_SETTING, 7);
  const days = (DAY_OPTIONS as readonly number[]).includes(savedDays) ? savedDays : 7;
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

  const columns = useMemo<Column[]>(() => {
    const lastDay = addDays(today, days - 1);
    const cols: Column[] = [];
    const late = open.filter((t) => t.due_date !== null && t.due_date < today);
    if (late.length) {
      cols.push({ key: "overdue", title: "באיחור", tasks: late, tone: "overdue", drop: false, canAdd: false, showDue: true });
    }
    for (let i = 0; i < days; i++) {
      const date = addDays(today, i);
      const wd = DAY_LONG[weekday(date)];
      cols.push({
        key: date,
        title: i === 0 ? "היום" : i === 1 ? "מחר" : `יום ${wd}`,
        sub: i < 2 ? `${wd} · ${formatShort(date, today)}` : formatShort(date, today),
        tasks: open.filter((t) => t.due_date === date).sort(compareInDay),
        tone: i === 0 ? "today" : "normal",
        due: date,
        drop: true,
        canAdd: true,
        showDue: false,
      });
    }
    const later = open.filter((t) => t.due_date !== null && t.due_date > lastDay);
    if (later.length) {
      cols.push({ key: "later", title: "מאוחר יותר", tasks: later, tone: "muted", drop: false, canAdd: false, showDue: true });
    }
    const undated = open.filter((t) => t.due_date === null).sort(compareInDay);
    if (undated.length) {
      cols.push({ key: "undated", title: "ללא תאריך", tasks: undated, tone: "muted", drop: true, canAdd: true, showDue: false });
    }
    return cols;
  }, [open, today, days]);

  const firstSpace = [...selected][0];

  function toggle(id: string) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSetting(SETTING, [...next]);
  }

  return (
    <div>
      <div className="max-w-3xl">
        <div className="mb-4 flex items-center gap-3">
          <h1 className="flex-1 text-2xl font-bold text-slate-900">דשבורד</h1>
          <button
            type="button"
            onClick={() => openEditor({ kind: "task-new", spaceId: firstSpace })}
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

        <div className="mb-5 grid grid-cols-3 gap-2 text-center">
          <Stat label="באיחור" value={overdue} tone="text-red-600" />
          <Stat label="להיום" value={dueToday} tone="text-emerald-700" />
          <Stat label="פתוחות" value={open.length} tone="text-slate-900" />
        </div>
      </div>

      <div className="mb-3 flex items-center gap-3">
        <h2 className="text-sm font-semibold text-slate-700">הימים הקרובים</h2>
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs" role="group" aria-label="כמה ימים להציג">
          {DAY_OPTIONS.map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setSetting(DAYS_SETTING, n)}
              aria-pressed={days === n}
              className={cn(
                "rounded-md px-3 py-1 font-medium transition",
                days === n ? "bg-slate-900 text-white" : "text-slate-500",
              )}
            >
              {n} ימים
            </button>
          ))}
        </div>
        <span className="hidden text-xs text-slate-400 sm:inline">אפשר לגרור משימה ליום אחר</span>
      </div>

      {selected.size === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-slate-500">
          בחר לפחות מרחב אחד כדי לראות משימות.
        </div>
      ) : (
        <DayBoard columns={columns} firstSpace={firstSpace} />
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
