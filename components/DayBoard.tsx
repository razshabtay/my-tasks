"use client";

import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  closestCenter,
  getFirstCollision,
  pointerWithin,
  rectIntersection,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useMemo, useState, type ReactNode } from "react";
import { MANUAL_BASE } from "@/lib/priority";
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
  /** tasks can be dropped (and re-ordered) here */
  drop: boolean;
  /** show the "+ add task" button */
  canAdd: boolean;
  /** show each card's own date pill (the column itself is not a single day) */
  showDue: boolean;
}

type Order = Record<string, string[]>;

const COL = "col:";
const isColId = (id: UniqueIdentifier) => String(id).startsWith(COL);

function containerOf(order: Order, id: UniqueIdentifier): string | undefined {
  if (isColId(id)) return String(id).slice(COL.length);
  return Object.keys(order).find((k) => order[k].includes(String(id)));
}

/**
 * The day columns. A card can be dragged inside its day to put it where you want it,
 * or into another day (mouse: drag, touch: press and hold). While dragging, `order`
 * holds the live arrangement; the real tasks are written once, on drop.
 */
export function DayBoard({ columns, firstSpace }: { columns: Column[]; firstSpace?: string }) {
  const { toast, openEditor } = useUI();
  const [order, setOrder] = useState<Order | null>(null);
  const [active, setActive] = useState<{ task: Task; width?: number; origin: string } | null>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );

  const byId = useMemo(() => new Map(columns.flatMap((c) => c.tasks).map((t) => [t.id, t])), [columns]);
  const dropColumns = useMemo(() => new Set(columns.filter((c) => c.drop).map((c) => c.key)), [columns]);

  // pointer inside a column -> the closest card of that column (or the column itself when it is empty)
  const collide: CollisionDetection = (args) => {
    const pointer = pointerWithin(args);
    const hits = pointer.length ? pointer : rectIntersection(args);
    let overId = getFirstCollision(hits, "id");
    if (overId != null && order && isColId(overId)) {
      const items = order[String(overId).slice(COL.length)] ?? [];
      if (items.length) {
        overId =
          closestCenter({
            ...args,
            droppableContainers: args.droppableContainers.filter((c) => c.id !== overId && items.includes(String(c.id))),
          })[0]?.id ?? overId;
      }
    }
    return overId != null ? [{ id: overId }] : [];
  };

  function onDragStart(e: DragStartEvent) {
    const task = byId.get(String(e.active.id));
    if (!task) return;
    const snapshot: Order = Object.fromEntries(columns.map((c) => [c.key, c.tasks.map((t) => t.id)]));
    setOrder(snapshot);
    setActive({ task, width: e.active.rect.current.initial?.width, origin: containerOf(snapshot, task.id) ?? "" });
  }

  function onDragOver(e: DragOverEvent) {
    const { active: a, over } = e;
    if (!order || !over) return;
    const from = containerOf(order, a.id);
    const to = containerOf(order, over.id);
    if (!from || !to || from === to || !dropColumns.has(to)) return;
    setOrder((prev) => {
      if (!prev) return prev;
      const target = prev[to];
      let index = target.length;
      if (!isColId(over.id)) {
        const overIndex = target.indexOf(String(over.id));
        const translated = a.rect.current.translated;
        const below = translated ? translated.top > over.rect.top + over.rect.height / 2 : false;
        index = overIndex + (below ? 1 : 0);
      }
      return {
        ...prev,
        [from]: prev[from].filter((id) => id !== String(a.id)),
        [to]: [...target.slice(0, index), String(a.id), ...target.slice(index)],
      };
    });
  }

  function onDragEnd(e: DragEndEvent) {
    const cur = order;
    const info = active;
    setOrder(null);
    setActive(null);
    if (!cur || !info || !e.over) return;
    const id = String(e.active.id);
    const finalKey = containerOf(cur, id);
    if (!finalKey || !dropColumns.has(finalKey)) return;

    let list = cur[finalKey];
    if (!isColId(e.over.id) && containerOf(cur, e.over.id) === finalKey) {
      const from = list.indexOf(id);
      const to = list.indexOf(String(e.over.id));
      if (from >= 0 && to >= 0 && from !== to) list = arrayMove(list, from, to);
    }

    const moved = finalKey !== info.origin;
    const original = columns.find((c) => c.key === finalKey)?.tasks.map((t) => t.id) ?? [];
    if (!moved && list.join() === original.join()) return; // dropped back where it was

    const target = columns.find((c) => c.key === finalKey)!;
    const before = getState().tasks.find((t) => t.id === id && !t.deleted);
    if (!before) return;
    const newDue = target.due ?? null;
    if (moved && newDue === null && before.repeat) {
      toast("משימה חוזרת חייבת תאריך");
      return;
    }

    list.forEach((taskId, i) => {
      const sort = MANUAL_BASE + i;
      if (taskId === id) {
        updateTask(id, {
          sort,
          ...(moved
            ? { due_date: newDue, ...(before.repeat && newDue ? { repeat: followDueChange(before.repeat, before.due_date, newDue) } : {}) }
            : {}),
        });
      } else {
        const t = getState().tasks.find((x) => x.id === taskId && !x.deleted);
        if (t && t.sort !== sort) updateTask(taskId, { sort });
      }
    });

    if (moved) {
      toast(target.key === "undated" ? "הועברה ללא תאריך" : `הועברה ל${target.title}`, {
        label: "ביטול",
        run: () => restoreTask(before),
      });
    }
  }

  const shown = columns.map((c) => ({
    col: c,
    tasks: order ? (order[c.key] ?? []).map((id) => byId.get(id)).filter((t): t is Task => !!t) : c.tasks,
  }));

  return (
    <DndContext
      id="day-board"
      sensors={sensors}
      collisionDetection={collide}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={() => {
        setOrder(null);
        setActive(null);
      }}
    >
      <div
        className={cn(
          "-mx-4 flex items-start gap-3 overflow-x-auto px-4 pb-4 md:-mx-8 md:px-8",
          active ? "snap-none" : "snap-x snap-mandatory md:snap-none",
        )}
      >
        {shown.map(({ col, tasks }) => (
          <BoardColumn
            key={col.key}
            col={col}
            count={tasks.length}
            highlight={!!active && active.origin !== col.key && tasks.some((t) => t.id === active.task.id)}
          >
            <SortableContext
              items={tasks.map((t) => t.id)}
              strategy={verticalListSortingStrategy}
              disabled={col.drop ? false : { droppable: true }}
            >
              {tasks.map((t) => (
                <SortableTask key={t.id} task={t} showDue={col.showDue} />
              ))}
            </SortableContext>
            {col.canAdd && (
              <button
                type="button"
                onClick={() => openEditor({ kind: "task-new", spaceId: firstSpace, due: col.due })}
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

function BoardColumn({ col, count, highlight, children }: { col: Column; count: number; highlight: boolean; children: ReactNode }) {
  const { setNodeRef } = useDroppable({ id: `${COL}${col.key}`, disabled: !col.drop });
  return (
    <section
      ref={setNodeRef}
      aria-label={col.title}
      className={cn(
        "w-[78vw] max-w-[19rem] shrink-0 snap-start rounded-2xl border p-2.5 transition-colors md:w-72",
        col.tone === "today" ? "border-emerald-200 bg-emerald-50/60" : "border-slate-200 bg-slate-50/80",
        highlight && "border-indigo-400 bg-indigo-50 ring-2 ring-indigo-300",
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
        {count > 0 && <span className="ms-auto text-xs text-slate-400">{count}</span>}
      </header>
      <div className="space-y-2">{children}</div>
    </section>
  );
}

function SortableTask({ task, showDue }: { task: Task; showDue: boolean }) {
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({ id: task.id });
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn("select-none [-webkit-touch-callout:none]", isDragging && "opacity-30")}
    >
      <TaskRow task={task} showSpace compact showDue={showDue} />
    </div>
  );
}
