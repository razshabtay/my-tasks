"use client";

import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  rectIntersection,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { useState } from "react";
import { followDueChange } from "@/lib/recurrence";
import { getState, restoreTask, updateTask } from "@/lib/store";
import type { Task } from "@/lib/types";
import { TaskRow } from "./TaskRow";
import { cn, useUI } from "./ui";

export interface Column {
  key: string;
  title: string;
  sub?: string;
  tasks: Task[];
  tone: "overdue" | "today" | "normal" | "muted";
  /** due date a task dropped here (or added here) gets; undefined = no date */
  due?: string;
  /** tasks can be dropped here */
  drop: boolean;
  /** show the "+ add task" button */
  canAdd: boolean;
  /** show each card's own date pill (the column itself is not a single day) */
  showDue: boolean;
}

const collide: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  return hits.length ? hits : rectIntersection(args);
};

/** The day columns. Cards can be dragged from one day to another (mouse: drag, touch: press and hold). */
export function DayBoard({ columns, firstSpace }: { columns: Column[]; firstSpace?: string }) {
  const { toast, openEditor } = useUI();
  const [active, setActive] = useState<{ task: Task; width?: number } | null>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );

  function onDragStart(e: DragStartEvent) {
    const task = columns.flatMap((c) => c.tasks).find((t) => t.id === e.active.id);
    if (task) setActive({ task, width: e.active.rect.current.initial?.width });
  }

  function onDragEnd(e: DragEndEvent) {
    setActive(null);
    if (!e.over) return;
    const col = columns.find((c) => `col:${c.key}` === e.over!.id);
    const before = getState().tasks.find((t) => t.id === e.active.id && !t.deleted);
    if (!col || !col.drop || !before) return;
    const newDue = col.due ?? null;
    if (newDue === before.due_date) return;
    if (newDue === null && before.repeat) {
      toast("משימה חוזרת חייבת תאריך");
      return;
    }
    updateTask(before.id, {
      due_date: newDue,
      ...(before.repeat && newDue ? { repeat: followDueChange(before.repeat, before.due_date, newDue) } : {}),
    });
    toast(col.key === "undated" ? "הועברה ללא תאריך" : `הועברה ל${col.title}`, {
      label: "ביטול",
      run: () => restoreTask(before),
    });
  }

  return (
    <DndContext
      id="day-board"
      sensors={sensors}
      collisionDetection={collide}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => setActive(null)}
    >
      <div
        className={cn(
          "-mx-4 flex items-start gap-3 overflow-x-auto px-4 pb-4 md:-mx-8 md:px-8",
          active ? "snap-none" : "snap-x snap-mandatory md:snap-none",
        )}
      >
        {columns.map((c) => (
          <BoardColumn key={c.key} col={c}>
            {c.tasks.map((t) => (
              <DraggableTask key={t.id} task={t} showDue={c.showDue} />
            ))}
            {c.canAdd && (
              <button
                type="button"
                onClick={() => openEditor({ kind: "task-new", spaceId: firstSpace, due: c.due })}
                className="flex w-full items-center gap-2 rounded-xl border border-dashed border-slate-300 px-3 py-2 text-sm text-slate-400 transition hover:border-slate-400 hover:text-slate-600"
              >
                <span className="text-lg leading-none">+</span>
                הוסף משימה
              </button>
            )}
          </BoardColumn>
        ))}
      </div>
      <DragOverlay dropAnimation={null}>
        {active ? (
          <div style={{ width: active.width }} className="rotate-1 opacity-95 shadow-xl [&>div]:shadow-xl">
            <TaskRow task={active.task} showSpace compact showDue />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

function BoardColumn({ col, children }: { col: Column; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: `col:${col.key}`, disabled: !col.drop });
  return (
    <section
      ref={setNodeRef}
      aria-label={col.title}
      className={cn(
        "w-[78vw] max-w-[19rem] shrink-0 snap-start rounded-2xl border p-2.5 transition-colors md:w-72",
        col.tone === "today" ? "border-emerald-200 bg-emerald-50/60" : "border-slate-200 bg-slate-50/80",
        isOver && "border-indigo-400 bg-indigo-50 ring-2 ring-indigo-300",
      )}
    >
      <header className="mb-2 flex items-baseline gap-2 px-1">
        <h3
          className={cn(
            "text-[15px] font-bold",
            col.tone === "overdue" ? "text-red-600" : col.tone === "today" ? "text-emerald-800" : "text-slate-900",
          )}
        >
          {col.title}
        </h3>
        {col.sub && <span className="text-xs text-slate-500">{col.sub}</span>}
        {col.tasks.length > 0 && <span className="ms-auto text-xs text-slate-400">{col.tasks.length}</span>}
      </header>
      <div className="space-y-2">{children}</div>
    </section>
  );
}

function DraggableTask({ task, showDue }: { task: Task; showDue: boolean }) {
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: task.id });
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      className={cn("select-none [-webkit-touch-callout:none]", isDragging && "opacity-30")}
    >
      <TaskRow task={task} showSpace compact showDue={showDue} />
    </div>
  );
}
