"use client";

import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  closestCenter,
  getFirstCollision,
  pointerWithin,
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
import { CSS, getEventCoordinates } from "@dnd-kit/utilities";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Column } from "@/lib/boardColumns";
import { createEdgeStepper } from "@/lib/edgeStep";
import { staggerDelay } from "@/lib/motion";
import { MANUAL_BASE, isManual } from "@/lib/priority";
import { followDueChange } from "@/lib/recurrence";
import { getState, resetManualOrder, restoreTask, updateTask } from "@/lib/store";
import type { Task } from "@/lib/types";
import { DragCard } from "./DragCard";
import { QuickAdd } from "./QuickAdd";
import { TaskRow } from "./TaskRow";
import { cn, useUI } from "./ui";

export type { Column };

type Order = Record<string, string[]>;

/**
 * Dragging a card to the side of the board moves the board:
 * - one day per screen (a phone held upright): a step to the next day after a short hold at the edge; while the hold goes on, another
 *   step only once the board has been standing still for a good while (see lib/edgeStep), so it never runs away with the card, and
 *   the day it stands on when the card leaves the edge, or is let go, is the day it lands on;
 * - several days on screen (tablet, desktop): a gentle continuous scroll that speeds up the closer the card is to the edge.
 */
const STEP_ZONE = 64;
const STEP_FIRST_MS = 600;
const STEP_NEXT_MS = 1500;
const GLIDE_ZONE = 96;
const GLIDE_SPEED = 520;
/** the board never gets shorter than this on a wide screen, even when a lot sits above it */
const MIN_BOARD_HEIGHT = 420;

/** Scroll the board so the next day in the given direction (-1 = the left side, +1 = the right side) sits in the middle of the screen. */
function stepBoard(board: HTMLElement, dir: -1 | 1) {
  const box = board.getBoundingClientRect();
  const mid = (box.left + box.right) / 2;
  const centres = [...board.children]
    .filter((c) => c.tagName === "SECTION")
    .map((c) => {
      const r = c.getBoundingClientRect();
      return (r.left + r.right) / 2;
    });
  const next =
    dir < 0
      ? centres.filter((x) => x < mid - 8).sort((a, b) => b - a)[0]
      : centres.filter((x) => x > mid + 8).sort((a, b) => a - b)[0];
  if (next === undefined) return;
  board.scrollTo({ left: board.scrollLeft + (next - mid), behavior: "smooth" });
}

const COL = "col:";
const isColId = (id: UniqueIdentifier) => String(id).startsWith(COL);

function containerOf(order: Order, id: UniqueIdentifier): string | undefined {
  if (isColId(id)) return String(id).slice(COL.length);
  return Object.keys(order).find((k) => order[k].includes(String(id)));
}

/**
 * The day columns. Inside a day the tasks are ordered by the traffic light on their own; a card can be dragged
 * inside its day to put it where you want it, or into another day (mouse: drag, touch: press and hold) where it
 * takes its traffic-light place again. While dragging, `order` holds the live arrangement; the real tasks are
 * written once, on drop.
 */
export function DayBoard({
  columns,
  firstSpace,
  showSpace = true,
  startKey = 0,
}: {
  columns: Column[];
  firstSpace?: string;
  /** show each card's space pill (off inside a space: they are all the same) */
  showSpace?: boolean;
  /** each time this changes the board glides back to its first day (today) */
  startKey?: number;
}) {
  const { toast } = useUI();
  const [order, setOrder] = useState<Order | null>(null);
  const [active, setActive] = useState<{ task: Task; width?: number; origin: string } | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const arrowsRef = useRef<HTMLDivElement>(null);
  const pointerX = useRef<number | null>(null);
  const pointerY = useRef<number | null>(null);
  const touchTarget = useRef<EventTarget | null>(null); // the element the finger first touched (see the drag effect)
  const [edges, setEdges] = useState({ left: false, right: false });
  const dragging = active !== null;
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );

  // While a card is held near the left or right edge of the board, scroll the board that way (works the same in right-to-left).
  useEffect(() => {
    const el = boardRef.current;
    if (!dragging || !el) return;
    // the real finger/mouse position (the library's own drag offset also counts the board's scrolling, which would drift)
    const track = (ev: Event) => {
      const c = getEventCoordinates(ev);
      if (c) {
        pointerX.current = c.x;
        pointerY.current = c.y;
      }
    };
    document.addEventListener("mousemove", track);
    document.addEventListener("touchmove", track, { passive: true });
    // A finger's touchmoves always go to the element it first touched. When the card changes day it is re-created in the new day, the
    // touched element leaves the page, and its touchmoves no longer reach the document: the position would freeze at the last edge the
    // card was held at, and the board would keep stepping that way whatever the finger does (it could not be brought back). So listen there too.
    const touched = touchTarget.current;
    touched?.addEventListener("touchmove", track, { passive: true });
    let raf = 0;
    let last = performance.now();
    let carry = 0;
    let carryY = 0;
    const stepper = createEdgeStepper(STEP_FIRST_MS, STEP_NEXT_MS);
    let lastLeft = el.scrollLeft; // to tell when the board is gliding to a new day
    const tick = (now: number) => {
      const dt = Math.min(now - last, 50) / 1000;
      last = now;
      const x = pointerX.current;
      const first = el.firstElementChild;
      if (x !== null && first) {
        const rect = el.getBoundingClientRect();
        const onePerScreen = first.getBoundingClientRect().width > rect.width * 0.75;
        if (onePerScreen) {
          const dir = x < rect.left + STEP_ZONE ? -1 : x > rect.right - STEP_ZONE ? 1 : 0;
          const moving = el.scrollLeft !== lastLeft;
          lastLeft = el.scrollLeft;
          const step = stepper.update(dir, moving, now);
          if (step) stepBoard(el, step);
        } else {
          const zone = Math.min(GLIDE_ZONE, rect.width / 4);
          const dir = x < rect.left + zone ? -1 : x > rect.right - zone ? 1 : 0;
          if (dir) {
            const depth = Math.min(dir < 0 ? (rect.left + zone - x) / zone : (x - (rect.right - zone)) / zone, 1);
            carry += dir * depth * depth * GLIDE_SPEED * dt;
            const whole = Math.trunc(carry);
            if (whole) {
              el.scrollLeft += whole;
              carry -= whole;
            }
          }
        }
      }
      // the board is as tall as the screen on a wide display and scrolls up and down inside itself: glide that way too
      const y = pointerY.current;
      if (y !== null && el.scrollHeight > el.clientHeight + 1) {
        const rect = el.getBoundingClientRect();
        const top = Math.max(rect.top, 0);
        const bottom = Math.min(rect.bottom, window.innerHeight);
        const zone = Math.min(GLIDE_ZONE, (bottom - top) / 4);
        const dir = y < top + zone ? -1 : y > bottom - zone ? 1 : 0;
        if (dir) {
          const depth = Math.min(dir < 0 ? (top + zone - y) / zone : (y - (bottom - zone)) / zone, 1);
          carryY += dir * depth * depth * GLIDE_SPEED * dt;
          const whole = Math.trunc(carryY);
          if (whole) {
            el.scrollTop += whole;
            carryY -= whole;
          }
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("mousemove", track);
      document.removeEventListener("touchmove", track);
      touched?.removeEventListener("touchmove", track);
      touchTarget.current = null;
      pointerX.current = null;
      pointerY.current = null;
    };
  }, [dragging]);

  // On a wide screen with a mouse the board is no taller than the screen, so its sideways scroll bar is always in view (not at the bottom
  // of the longest day, hundreds of pixels down) and the days scroll up and down inside it; two arrows at the middle of what is on screen
  // move the board a few days at a time. A touch screen (an iPad) has no scroll bar to keep in view and swipes instead, so there the board
  // is as tall as its longest day: the page scrolls up and down, the board only sideways, from the first day to the last, and there
  // is no box of its own to get stuck in. A phone keeps one day per screen and the page's own scrolling: nothing below runs there
  // (no observers, no scroll listeners), so the phone board behaves exactly as it did before this was added.
  useEffect(() => {
    const el = boardRef.current;
    if (!el) return;
    const wide = window.matchMedia("(min-width: 768px)");
    const touch = window.matchMedia("(pointer: coarse)");
    const start = () => {
      const place = () => {
        const bar = arrowsRef.current;
        if (!bar) return;
        const rect = el.getBoundingClientRect();
        const top = Math.max(rect.top, 0);
        const bottom = Math.min(rect.bottom, window.innerHeight);
        bar.style.top = `${Math.max((top + bottom) / 2 - rect.top, 0)}px`;
      };
      const measure = () => {
        let wanted = ""; // touch: no cap, the board is as tall as its longest day
        if (!touch.matches) {
          const top = el.getBoundingClientRect().top + window.scrollY;
          const room = window.innerHeight - 96; // never taller than the screen
          const height = Math.min(room, Math.max(window.innerHeight - top - 16, MIN_BOARD_HEIGHT));
          wanted = `${Math.round(height)}px`;
        }
        if (el.style.maxHeight !== wanted) el.style.maxHeight = wanted;
        const max = el.scrollWidth - el.clientWidth;
        const rtl = getComputedStyle(el).direction === "rtl";
        const at = el.scrollLeft; // right-to-left: 0 at the first day, going negative towards the last
        const canLeft = rtl ? at > 2 - max : at > 2;
        const canRight = rtl ? at < -2 : at < max - 2;
        const show = max > 4;
        const next = { left: show && canLeft, right: show && canRight };
        setEdges((p) => (p.left === next.left && p.right === next.right ? p : next));
        place();
      };
      const watcher = new ResizeObserver(measure); // also runs once on start
      watcher.observe(el);
      watcher.observe(document.body); // what sits above the board changed (filters opened, a bar appeared)
      [...el.children].forEach((c) => watcher.observe(c));
      el.addEventListener("scroll", measure, { passive: true });
      window.addEventListener("scroll", place, { passive: true });
      window.addEventListener("resize", measure);
      return () => {
        watcher.disconnect();
        el.removeEventListener("scroll", measure);
        window.removeEventListener("scroll", place);
        window.removeEventListener("resize", measure);
      };
    };
    let stop: (() => void) | null = null;
    const apply = () => {
      stop?.();
      stop = null;
      if (wide.matches) stop = start();
      else el.style.maxHeight = ""; // turned to a phone-sized window (or a phone turned upright): back to the page's own height
    };
    apply();
    wide.addEventListener("change", apply);
    touch.addEventListener("change", apply); // a mouse plugged into (or taken off) an iPad
    return () => {
      wide.removeEventListener("change", apply);
      touch.removeEventListener("change", apply);
      stop?.();
    };
  }, [columns.length]);

  // the "היום" button: back to the first day (today), whichever day the board is showing
  useEffect(() => {
    if (startKey) boardRef.current?.scrollTo({ left: 0, top: 0, behavior: "smooth" });
  }, [startKey]);

  function nudge(dir: -1 | 1) {
    const el = boardRef.current;
    el?.scrollBy({ left: dir * el.clientWidth * 0.75, behavior: "smooth" });
  }

  const byId = useMemo(() => new Map(columns.flatMap((c) => c.tasks).map((t) => [t.id, t])), [columns]);
  const dropColumns = useMemo(() => new Set(columns.filter((c) => c.drop).map((c) => c.key)), [columns]);

  // pointer inside a column -> the closest card of that column (or the column itself when it is empty).
  // Only the pointer decides: falling back to "which box overlaps the dragged card" lets a card that just
  // changed column flip straight back (the layout moved under it), and that ping-pong never settles.
  const collide: CollisionDetection = (args) => {
    let overId = getFirstCollision(pointerWithin(args), "id");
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
    const start = getEventCoordinates(e.activatorEvent);
    pointerX.current = start?.x ?? null;
    pointerY.current = start?.y ?? null;
    touchTarget.current = e.activatorEvent.target;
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

    if (moved) {
      // into another day: it takes its traffic-light place there (sort 0), the hand-placed ones stay as they are
      updateTask(id, {
        sort: 0,
        due_date: newDue,
        ...(before.repeat && newDue ? { repeat: followDueChange(before.repeat, before.due_date, newDue) } : {}),
      });
    } else {
      list.forEach((taskId, i) => {
        const sort = MANUAL_BASE + i;
        const t = getState().tasks.find((x) => x.id === taskId && !x.deleted);
        if (t && t.sort !== sort) updateTask(taskId, { sort });
      });
    }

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
  const handPlaced = columns.flatMap((c) => (c.drop ? c.tasks.filter(isManual).map((t) => t.id) : []));

  return (
    <>
    {handPlaced.length > 0 && (
      <div className="mb-3 flex items-center gap-2 text-xs text-slate-500">
        <span>סידרת {handPlaced.length === 1 ? "משימה אחת" : `${handPlaced.length} משימות`} ידנית.</span>
        <button
          type="button"
          onClick={() => {
            resetManualOrder(handPlaced);
            toast("הכול מסודר לפי הרמזור");
          }}
          className="rounded-full border border-slate-300 bg-white px-3 py-1 font-medium text-slate-700 hover:bg-slate-50"
        >
          🚦 סדר לפי רמזור
        </button>
      </div>
    )}
    <DndContext
      id="day-board"
      sensors={sensors}
      collisionDetection={collide}
      // the library scrolls sideways only for left-to-right boards (it reads scrollLeft<=0 as "at the left end" and never scrolls a right-to-left one that way), so the board scrolls itself, below
      autoScroll={{ canScroll: (el) => el !== boardRef.current, layoutShiftCompensation: false }}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={() => {
        setOrder(null);
        setActive(null);
      }}
    >
      <div className="relative">
      <div
        ref={boardRef}
        className={cn(
          "-mx-4 flex scroll-px-4 items-start gap-8 overflow-x-auto px-4 pb-4 md:-mx-8 md:scroll-px-8 md:gap-3 md:overscroll-x-contain md:px-8",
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
              {tasks.map((t, i) => (
                <SortableTask key={t.id} task={t} index={i} showDue={col.showDue} showSpace={showSpace} />
              ))}
            </SortableContext>
            {col.canAdd && <QuickAdd due={col.due ?? null} spaceId={firstSpace} />}
          </BoardColumn>
        ))}
      </div>
      {/* wide screens with a mouse only: a touch screen swipes, and the arrows would only cover cards */}
      <div ref={arrowsRef} className="pointer-events-none absolute inset-x-0 top-1/2 z-20 hidden h-0 md:[@media(pointer:fine)]:block">
        {edges.left && !active && (
          <button
            type="button"
            onClick={() => nudge(-1)}
            aria-label="גלול שמאלה לימים הבאים"
            className="pointer-events-auto absolute -left-4 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-slate-200 bg-white/95 text-slate-600 shadow-lg hover:bg-white hover:text-slate-900"
          >
            <Chevron dir="left" />
          </button>
        )}
        {edges.right && !active && (
          <button
            type="button"
            onClick={() => nudge(1)}
            aria-label="גלול ימינה לימים הקודמים"
            className="pointer-events-auto absolute -right-4 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-slate-200 bg-white/95 text-slate-600 shadow-lg hover:bg-white hover:text-slate-900"
          >
            <Chevron dir="right" />
          </button>
        )}
      </div>
      </div>
      <DragOverlay dropAnimation={null}>
        {active ? (
          <DragCard pointerX={pointerX} width={active.width}>
            <TaskRow task={active.task} showSpace={showSpace} compact showDue />
          </DragCard>
        ) : null}
      </DragOverlay>
    </DndContext>
    </>
  );
}

function Chevron({ dir }: { dir: "left" | "right" }) {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={dir === "left" ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"} />
    </svg>
  );
}

function BoardColumn({
  col,
  count,
  highlight,
  children,
}: {
  col: Column;
  count: number;
  highlight: boolean;
  children: ReactNode;
}) {
  const { setNodeRef } = useDroppable({ id: `${COL}${col.key}`, disabled: !col.drop });
  return (
    <section
      ref={setNodeRef}
      aria-label={col.title}
      className={cn(
        // the day a card is held over swells a little (scale does not move anything else)
        "shrink-0 snap-start snap-always rounded-2xl border p-2.5 transition-[background-color,border-color,box-shadow,scale] duration-300 ease-[var(--ease-soft)] md:snap-normal",
        "w-full md:w-72",
        col.tone === "today" ? "border-emerald-200 bg-emerald-50/60" : "border-slate-200 bg-slate-50/80",
        highlight && "scale-[1.02] border-indigo-400 bg-indigo-50 ring-2 ring-indigo-300",
      )}
    >
      <header
        className={cn(
          // wide screens only: stays at the top of the board while the day's tasks scroll under it (solid colour so they do not show
          // through). A phone has no inner scrolling, and a sticky header inside its swipeable row is a risk for iOS for nothing.
          "mb-2 flex items-baseline gap-2 px-1 md:sticky md:top-0 md:z-10 md:-mx-1 md:-mt-1 md:mb-1 md:rounded-lg md:px-2 md:pb-1.5 md:pt-1",
          highlight ? "md:bg-indigo-50" : col.tone === "today" ? "md:bg-emerald-50" : "md:bg-slate-50",
        )}
      >
        <h3
          className={cn(
            "text-[0.9375rem] font-bold",
            col.tone === "today" ? "text-emerald-800" : "text-slate-900",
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

function SortableTask({ task, index, showDue, showSpace }: { task: Task; index: number; showDue: boolean; showSpace: boolean }) {
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({ id: task.id });
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      // the slot a ticked card closes up (see collapseCard); its `transform` belongs to dnd-kit, so the entrance plays on the inner div
      data-slot
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className="select-none [-webkit-touch-callout:none]"
    >
      {/* the card left behind while it is in the hand fades down, and comes back up when it lands */}
      <div
        className={cn("fx-card-in transition-opacity duration-300", isDragging && "opacity-30")}
        style={{ animationDelay: `${staggerDelay(index)}ms` }}
      >
        <TaskRow task={task} showSpace={showSpace} compact showDue={showDue} />
      </div>
    </div>
  );
}
