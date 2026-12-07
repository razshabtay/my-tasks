"use client";

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useRef, useState } from "react";
import { MAX_SUBTASKS, MAX_SUBTASK_TITLE, moveSubtask, newSubtask } from "@/lib/subtasks";
import type { Subtask } from "@/lib/types";
import { cn } from "./ui";

/**
 * The checklist inside a task (like Any.do): tick a line and it turns grey with a line through it, type in the last row
 * and press Enter to add the next one, drag the handle to re-order, ✕ to delete (a line with text asks "delete?" first).
 */
export function SubtaskList({ items, onChange }: { items: Subtask[]; onChange: (next: Subtask[]) => void }) {
  const [draft, setDraft] = useState("");
  const addRef = useRef<HTMLInputElement>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const done = items.filter((s) => s.done).length;

  function add() {
    const title = draft.trim();
    setDraft("");
    if (!title || items.length >= MAX_SUBTASKS) return;
    onChange([...items, newSubtask(title)]);
  }

  function patch(id: string, p: Partial<Subtask>) {
    onChange(items.map((s) => (s.id === id ? { ...s, ...p } : s)));
  }

  function onDragEnd(e: DragEndEvent) {
    if (!e.over || e.active.id === e.over.id) return;
    const from = items.findIndex((s) => s.id === e.active.id);
    const to = items.findIndex((s) => s.id === e.over!.id);
    onChange(moveSubtask(items, from, to));
  }

  return (
    <div>
      {items.length > 0 && (
        <p className="mb-1.5 text-xs text-slate-500">
          הושלמו {done} מתוך {items.length}
        </p>
      )}
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd} id="subtasks">
        <SortableContext items={items.map((s) => s.id)} strategy={verticalListSortingStrategy}>
          <ul className="space-y-0.5">
            {items.map((s) => (
              <SubtaskRow
                key={s.id}
                item={s}
                onTitle={(title) => patch(s.id, { title })}
                onToggle={() => patch(s.id, { done: !s.done })}
                onRemove={() => onChange(items.filter((x) => x.id !== s.id))}
                onEnter={() => addRef.current?.focus()}
              />
            ))}
          </ul>
        </SortableContext>
      </DndContext>

      <div className="mt-1 flex items-center gap-2 ps-6">
        <span className="h-6 w-6 shrink-0 rounded-full border-2 border-dashed border-slate-300" aria-hidden />
        <input
          ref={addRef}
          value={draft}
          maxLength={MAX_SUBTASK_TITLE}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              add();
            }
          }}
          onBlur={add}
          dir="rtl"
          enterKeyHint="next"
          placeholder={items.length >= MAX_SUBTASKS ? "הגעת למקסימום תת-משימות" : "הוסף תת-משימה"}
          disabled={items.length >= MAX_SUBTASKS}
          className="min-w-0 flex-1 bg-transparent py-2 text-[0.9375rem] outline-none placeholder:text-slate-400"
        />
      </div>
    </div>
  );
}

function SubtaskRow({
  item,
  onTitle,
  onToggle,
  onRemove,
  onEnter,
}: {
  item: Subtask;
  onTitle: (title: string) => void;
  onToggle: () => void;
  onRemove: () => void;
  onEnter: () => void;
}) {
  const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({ id: item.id });
  const [asking, setAsking] = useState(false); // "delete this line?" is showing
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform ? { ...transform, x: 0 } : null), transition }}
      className={cn("flex items-center gap-2 rounded-lg bg-white", isDragging && "relative z-10 opacity-80 shadow-md")}
    >
      <button
        type="button"
        aria-label="גרור לשינוי סדר"
        {...attributes}
        {...listeners}
        className="flex h-8 w-4 shrink-0 cursor-grab touch-none items-center justify-center text-slate-300 active:cursor-grabbing"
      >
        ⋮
      </button>
      <button
        type="button"
        onClick={onToggle}
        aria-label={item.done ? "החזר תת-משימה לפתוחה" : "סמן תת-משימה כבוצעה"}
        aria-pressed={item.done}
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition"
        style={{ borderColor: item.done ? "#cbd5e1" : "#94a3b8", background: item.done ? "#cbd5e1" : "transparent" }}
      >
        {item.done && (
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        )}
      </button>
      <input
        value={item.title}
        maxLength={MAX_SUBTASK_TITLE}
        onChange={(e) => onTitle(e.target.value)}
        onBlur={(e) => {
          if (!e.target.value.trim()) onRemove();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            onEnter();
          }
        }}
        dir="rtl"
        aria-label="תת-משימה"
        className={cn(
          "min-w-0 flex-1 bg-transparent py-2 text-[0.9375rem] outline-none",
          item.done ? "text-slate-400 line-through" : "text-slate-900",
        )}
      />
      {asking ? (
        <span className="flex shrink-0 items-center gap-1 text-sm">
          <button type="button" onClick={onRemove} className="rounded-lg bg-red-600 px-2.5 py-1 font-medium text-white">
            כן, מחק
          </button>
          <button type="button" onClick={() => setAsking(false)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-slate-700">
            לא
          </button>
        </span>
      ) : (
        <button
          type="button"
          // a line with text asks "delete?" first; an empty line just goes
          onClick={() => (item.title.trim() ? setAsking(true) : onRemove())}
          aria-label="מחק תת-משימה"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600"
        >
          ✕
        </button>
      )}
    </li>
  );
}
