"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { formatDayHeading } from "@/lib/dates";
import { buildRangeView, flatSorted, type RangeKey } from "@/lib/ranges";
import { tasksOf, updateSpace, useAppState } from "@/lib/store";
import { TaskRow } from "./TaskRow";
import { cn, useUI } from "./ui";

type Tab = RangeKey | "note";

const TABS: { key: Tab; label: string }[] = [
  { key: "all", label: "הכול" },
  { key: "7", label: "7 ימים" },
  { key: "10", label: "10 ימים" },
  { key: "note", label: "פתק" },
];

export function SpaceView({ spaceId }: { spaceId: string }) {
  const app = useAppState();
  const { today, openEditor } = useUI();
  const space = app.spaces.find((s) => s.id === spaceId && !s.deleted);
  const [tab, setTab] = useState<Tab>("all");

  const tasks = useMemo(() => tasksOf(spaceId, app), [app, spaceId]);
  const openCount = tasks.filter((t) => !t.done).length;

  if (!space) {
    return <div className="p-8 text-center text-slate-500">המרחב לא נמצא.</div>;
  }

  return (
    <div>
      <div className="mb-4 flex items-center gap-3">
        <span className="h-9 w-2 rounded-full" style={{ background: space.color }} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-2xl font-bold text-slate-900">{space.name}</h1>
          <div className="text-sm text-slate-500">{openCount} משימות פתוחות</div>
        </div>
        <button
          type="button"
          onClick={() => openEditor({ kind: "space-edit", id: space.id })}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-600"
          aria-label="עריכת מרחב"
        >
          ⚙
        </button>
        <button
          type="button"
          onClick={() => openEditor({ kind: "task-new", spaceId: space.id })}
          className="rounded-lg px-4 py-2 text-sm font-semibold text-white shadow-sm active:scale-95"
          style={{ background: space.color }}
        >
          + משימה חדשה
        </button>
      </div>

      <div className="mb-4 flex gap-1 rounded-xl bg-slate-200/60 p-1" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={cn(
              "flex-1 rounded-lg px-2 py-2 text-sm font-medium transition",
              tab === t.key ? "bg-white text-slate-900 shadow-sm" : "text-slate-600",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "note" ? (
        <SpaceNote key={space.id} spaceId={space.id} note={space.note} />
      ) : tab === "all" ? (
        <FlatList tasks={tasks} />
      ) : (
        <DaysList tasks={tasks} range={tab} today={today} />
      )}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-slate-500">{text}</div>;
}

function FlatList({ tasks }: { tasks: ReturnType<typeof tasksOf> }) {
  const sorted = useMemo(() => flatSorted(tasks), [tasks]);
  if (!sorted.length) return <Empty text="אין משימות עדיין. לחץ על ״משימה חדשה״ כדי להתחיל." />;
  return (
    <div className="space-y-2">
      {sorted.map((t) => (
        <TaskRow key={t.id} task={t} />
      ))}
    </div>
  );
}

function DaysList({ tasks, range, today }: { tasks: ReturnType<typeof tasksOf>; range: RangeKey; today: string }) {
  const view = useMemo(() => buildRangeView(tasks, range, today), [tasks, range, today]);
  const total = view.overdue.length + view.days.reduce((n, d) => n + d.tasks.length, 0) + view.done.length;
  if (!total) {
    return <Empty text={`אין משימות ב-${range} הימים הקרובים.`} />;
  }
  return (
    <div className="space-y-5">
      {view.overdue.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-semibold text-red-600">באיחור · {view.overdue.length}</h2>
          <div className="space-y-2">
            {view.overdue.map((t) => (
              <TaskRow key={t.id} task={t} />
            ))}
          </div>
        </section>
      )}
      {view.days.map((d) => (
        <section key={d.date}>
          <h2 className="mb-2 text-sm font-semibold text-slate-600">{formatDayHeading(d.date, today)}</h2>
          <div className="space-y-2">
            {d.tasks.map((t) => (
              <TaskRow key={t.id} task={t} />
            ))}
          </div>
        </section>
      ))}
      {view.done.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-semibold text-slate-400">בוצעו · {view.done.length}</h2>
          <div className="space-y-2">
            {view.done.map((t) => (
              <TaskRow key={t.id} task={t} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

/** Free-form notes for the space; saved automatically (and offline) as you type. */
function SpaceNote({ spaceId, note }: { spaceId: string; note: string }) {
  const [text, setText] = useState(note);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(text);
  useEffect(() => {
    latest.current = text;
  });

  // flush pending edit when leaving the tab
  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current);
        updateSpace(spaceId, { note: latest.current });
      }
    },
    [spaceId],
  );

  return (
    <div>
      <textarea
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => {
            timer.current = null;
            updateSpace(spaceId, { note: e.target.value });
          }, 500);
        }}
        placeholder="כתיבה חופשית: רעיונות, רשימות, כל מה שבא לך…"
        dir="auto"
        className="min-h-[55vh] w-full resize-y rounded-xl border border-slate-200 bg-white p-4 text-[15px] leading-relaxed text-slate-900 outline-none focus:border-slate-400"
      />
      <div className="mt-1 text-xs text-slate-400">נשמר אוטומטית</div>
    </div>
  );
}
