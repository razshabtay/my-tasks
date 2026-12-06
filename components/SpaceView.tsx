"use client";

import { useMemo, useState } from "react";
import { buildColumns } from "@/lib/boardColumns";
import { applyFilters, countActive } from "@/lib/filters";
import { tasksOf, updateSpace, useAppState, usePriorities } from "@/lib/store";
import { DayBoard } from "./DayBoard";
import { FilterBar, useStoredFilters } from "./FilterBar";
import { NoteEditor } from "./NoteEditor";
import { SlidingPill } from "./SlidingPill";
import { TaskList } from "./TaskList";
import { cn, useUI } from "./ui";

type Tab = "7" | "10" | "all" | "note";

// the order is the order of the tabs: 7 days first (the default), then 10, then everything, then the note
const TABS: { key: Tab; label: string }[] = [
  { key: "7", label: "7 ימים" },
  { key: "10", label: "10 ימים" },
  { key: "all", label: "כל המשימות" },
  { key: "note", label: "פתק" },
];

export function SpaceView({ spaceId }: { spaceId: string }) {
  const app = useAppState();
  const order = usePriorities();
  const { today, openEditor } = useUI();
  const space = app.spaces.find((s) => s.id === spaceId && !s.deleted);
  const [tab, setTab] = useState<Tab>("7");
  const [filters, setFilters] = useStoredFilters(`filters:space:${spaceId}`);

  const tasks = useMemo(() => tasksOf(spaceId, app), [app, spaceId]);
  const openCount = tasks.filter((t) => !t.done).length;
  const photoTaskIds = useMemo(() => new Set(app.attachments.filter((a) => !a.deleted).map((a) => a.task_id)), [app.attachments]);
  const filtered = useMemo(
    () => applyFilters(tasks, { ...filters, spaces: [] }, { today, photoTaskIds }),
    [tasks, filters, today, photoTaskIds],
  );
  const columns = useMemo(
    () => (tab === "7" || tab === "10" ? buildColumns(filtered, today, Number(tab), order, filters.show === "done") : []),
    [filtered, tab, today, order, filters.show],
  );

  if (!space) {
    return <div className="p-8 text-center text-slate-500">המרחב לא נמצא.</div>;
  }

  return (
    <div>
      <div className="mb-4 flex max-w-3xl items-center gap-3">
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
          className="rounded-lg px-4 py-2 text-sm font-semibold text-white shadow-sm"
          style={{ background: space.color }}
        >
          + משימה חדשה
        </button>
      </div>

      <div className="relative mb-4 flex max-w-3xl gap-1 overflow-hidden rounded-xl bg-slate-200/60 p-1" role="tablist">
        <SlidingPill index={TABS.findIndex((t) => t.key === tab)} count={TABS.length} pad={0.25} gap={0.25} className="rounded-lg bg-white shadow-sm" />
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={cn("relative flex-1 rounded-lg px-2 py-2 text-sm font-medium", tab === t.key ? "text-slate-900" : "text-slate-600")}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab !== "note" && <FilterBar filters={filters} onChange={setFilters} tasks={tasks} />}

      {/* each tab rises into place when it is picked */}
      <div key={tab} className="fx-view-in">
        {tab === "note" ? (
          <NoteEditor key={space.id} initial={space.note} onSave={(note) => updateSpace(space.id, { note })} />
        ) : tab === "all" ? (
          <TaskList
            tasks={filtered}
            empty={countActive(filters) > 0 ? "אין משימות שמתאימות לסינון." : "אין משימות עדיין. לחץ על ״משימה חדשה״ כדי להתחיל."}
          />
        ) : (
          <DayBoard columns={columns} firstSpace={space.id} showSpace={false} />
        )}
      </div>
    </div>
  );
}
