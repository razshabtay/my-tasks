"use client";

import { useMemo, useState } from "react";
import { buildColumns, buildMonthColumns } from "@/lib/boardColumns";
import { applyFilters, countActive, type TaskFilters } from "@/lib/filters";
import { activeSpaces, getSetting, setSetting, useAppState, usePriorities } from "@/lib/store";
import { CountUp } from "./CountUp";
import { DayBoard } from "./DayBoard";
import { FilterBar, useStoredFilters } from "./FilterBar";
import { NoteEditor } from "./NoteEditor";
import { SlidingPill } from "./SlidingPill";
import { TaskList } from "./TaskList";
import { cn, useUI } from "./ui";

const SETTING = "dashboardSpaces";
const DAYS_SETTING = "dashboardDays";
const NOTE_SETTING = "dashboardNote";
const DAY_OPTIONS = [5, 7, 10, "later"] as const; // the order of the buttons; 7 stays the default; "later" = the months board

type View = "board" | "all" | "note";

export function Dashboard() {
  const app = useAppState();
  const order = usePriorities();
  const { today, openEditor } = useUI();
  const spaces = useMemo(() => activeSpaces(app), [app.spaces]); // eslint-disable-line react-hooks/exhaustive-deps
  const [view, setView] = useState<View>("board");
  const [startKey, setStartKey] = useState(0); // bumped by the "היום" button: the days board glides back to today
  const [filters, setFilters] = useStoredFilters("filters:dashboard");
  const saved = getSetting<string[] | null>(SETTING, null);
  const savedDays = getSetting<number | "later">(DAYS_SETTING, 7);
  const range: (typeof DAY_OPTIONS)[number] = (DAY_OPTIONS as readonly unknown[]).includes(savedDays) ? (savedDays as (typeof DAY_OPTIONS)[number]) : 7;
  const later = range === "later";
  const days = later ? 10 : range;
  // null = never chosen = everything
  const selected = useMemo(
    () => new Set((saved ?? spaces.map((s) => s.id)).filter((id) => spaces.some((s) => s.id === id))),
    [saved, spaces],
  );

  const photoTaskIds = useMemo(() => new Set(app.attachments.filter((a) => !a.deleted).map((a) => a.task_id)), [app.attachments]);
  // the space chips above are the space filter here, so the filter itself never narrows by space
  const pool = useMemo(() => app.tasks.filter((t) => !t.deleted && selected.has(t.space_id)), [app.tasks, selected]);
  const filtered = useMemo(
    () => applyFilters(pool, { ...filters, spaces: [] }, { today, photoTaskIds }),
    [pool, filters, today, photoTaskIds],
  );
  // the boards show open tasks, or only the completed ones when the filter asks for that
  const showDone = filters.show === "done";
  const open = useMemo(() => filtered.filter((t) => t.done === showDone), [filtered, showDone]);
  const filtering = countActive(filters) > 0;
  const dueToday = open.filter((t) => t.due_date === today).length;

  const columns = useMemo(
    () => (later ? buildMonthColumns(open, today, order, showDone) : buildColumns(open, today, days, order, showDone)),
    [open, today, days, later, order, showDone],
  );

  const firstSpace = [...selected][0];

  function toggle(id: string) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSetting(SETTING, [...next]);
  }

  // a saved filter remembers the spaces it was made for; the dashboard keeps them in its own space chips
  const snapshot = (): TaskFilters => ({ ...filters, spaces: selected.size === spaces.length ? [] : [...selected] });
  function applySaved(f: TaskFilters) {
    const ids = f.spaces.filter((id) => spaces.some((s) => s.id === id));
    setSetting(SETTING, ids.length ? ids : spaces.map((s) => s.id));
    setFilters({ ...f, spaces: [] });
  }

  // pressing the active button again goes back to the days board
  const pick = (v: Exclude<View, "board">) => setView((cur) => (cur === v ? "board" : v));
  // "היום" always lands on the days board (5, 7 or 10 days, today first), from any other view and from any day the board is showing
  const goToday = () => {
    setView("board");
    setStartKey((k) => k + 1);
  };

  return (
    <div>
      <div className="max-w-3xl">
        <div className="mb-4 flex items-center gap-3">
          <h1 className="flex-1 text-2xl font-bold text-slate-900">דשבורד</h1>
          <button
            type="button"
            onClick={() => openEditor({ kind: "task-new", spaceId: firstSpace })}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white shadow-sm"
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

        <FilterBar filters={filters} onChange={setFilters} tasks={pool} snapshot={snapshot} onApplySaved={applySaved} />

        <div className="mb-5 grid grid-cols-3 gap-2 text-center" role="group" aria-label="תצוגות">
          <ViewButton active={false} onClick={goToday} label="היום" count={dueToday} tone="text-emerald-700" />
          <ViewButton active={view === "all"} onClick={() => pick("all")} label="כל המשימות" count={open.length} tone="text-slate-900" />
          <ViewButton active={view === "note"} onClick={() => pick("note")} label="פתק" icon="📝" tone="text-amber-600" />
        </div>
      </div>

      {/* each view rises into place when it is picked */}
      <div key={view} className="fx-view-in">
      {view === "note" ? (
        <NoteEditor initial={getSetting<string>(NOTE_SETTING, "")} onSave={(text) => setSetting(NOTE_SETTING, text)} />
      ) : selected.size === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-slate-500">
          בחר לפחות מרחב אחד כדי לראות משימות.
        </div>
      ) : view === "all" ? (
        <TaskList tasks={filtered} showSpace empty={filtering ? "אין משימות שמתאימות לסינון." : "אין משימות."} />
      ) : (
        <>
          <div className="mb-3 flex items-center gap-3">
            <h2 className="text-sm font-semibold text-slate-700">{later ? "בהמשך" : "הימים הקרובים"}</h2>
            <div
              className="relative grid grid-cols-4 overflow-hidden rounded-lg border border-slate-200 bg-white p-0.5 text-xs"
              role="group"
              aria-label="כמה ימים להציג"
            >
              <SlidingPill index={DAY_OPTIONS.findIndex((n) => n === range)} count={DAY_OPTIONS.length} pad={0.125} className="rounded-md bg-slate-900" />
              {DAY_OPTIONS.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setSetting(DAYS_SETTING, n)}
                  aria-pressed={range === n}
                  className={cn("relative whitespace-nowrap rounded-md px-3 py-1 font-medium", range === n ? "text-white" : "text-slate-500")}
                >
                  {n === "later" ? "מאוחר יותר" : `${n} ימים`}
                </button>
              ))}
            </div>
            {!later && <span className="hidden text-xs text-slate-400 sm:inline">אפשר לגרור משימה ליום אחר</span>}
          </div>
          <DayBoard columns={columns} firstSpace={firstSpace} startKey={startKey} />
        </>
      )}
      </div>
    </div>
  );
}

function ViewButton({
  active,
  onClick,
  label,
  count,
  icon,
  tone,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  count?: number;
  icon?: string;
  tone: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "rounded-xl border py-3 transition",
        active ? "border-slate-900 bg-slate-900 text-white shadow-md" : "border-slate-200 bg-white hover:border-slate-300",
      )}
    >
      <div className={cn("text-2xl font-bold", active ? "text-white" : tone)}>{count !== undefined ? <CountUp value={count} /> : icon}</div>
      <div className={cn("text-xs", active ? "text-white/80" : "text-slate-500")}>{label}</div>
    </button>
  );
}
