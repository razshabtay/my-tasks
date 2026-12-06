"use client";

import {
  DndContext,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type Modifier,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useState } from "react";
import { TOP_PRIORITY, newPriorityId, type PriorityDef } from "@/lib/priority";
import { SPACE_COLORS } from "@/lib/spaces";
import { deletePriority, savePriorities, usePriorities } from "@/lib/store";
import { Field, Modal } from "./Modal";
import { cn, useUI } from "./ui";

const lockX: Modifier = ({ transform }) => ({ ...transform, x: 0 });

/**
 * Manage priorities: add your own (name + colour), rename / recolour / delete them, and drag the list to
 * choose which one outranks which. Everything saves immediately and syncs.
 * purple ("זבנג וגמרנו") is pinned first; the built-ins keep their name and colour.
 */
export function PrioritySheet({ onClose, stacked = false }: { onClose: () => void; stacked?: boolean }) {
  const order = usePriorities();
  const { toast } = useUI();
  const [name, setName] = useState("");
  const [color, setColor] = useState(SPACE_COLORS[0]);
  const defs = order.defs;
  const top = defs.find((d) => d.id === TOP_PRIORITY);
  const movable = defs.filter((d) => d.id !== TOP_PRIORITY);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 8 } }),
  );

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    const ids = movable.map((d) => d.id);
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    if (from < 0 || to < 0) return;
    const moved = arrayMove(movable, from, to);
    savePriorities(top ? [top, ...moved] : moved);
  }

  function update(id: string, patch: Partial<Pick<PriorityDef, "name" | "color">>) {
    savePriorities(defs.map((d) => (d.id === id ? { ...d, ...patch, long: patch.name ?? d.long } : d)));
  }

  function add() {
    const n = name.trim().slice(0, 40);
    if (!n) {
      toast("צריך לתת שם לעדיפות");
      return;
    }
    if (defs.some((d) => d.name === n)) {
      toast("כבר יש עדיפות בשם הזה");
      return;
    }
    // a new one starts in front of "כשבארץ יתעוררו" (with the traffic light); drag it wherever you want
    const pink = defs.findIndex((d) => d.id === "pink");
    const next = [...defs];
    next.splice(pink < 0 ? next.length : pink, 0, { id: newPriorityId(), name: n, long: n, color, builtin: false });
    savePriorities(next);
    setName("");
  }

  return (
    <Modal title="ניהול עדיפויות" onClose={onClose} stacked={stacked}>
      <p className="mb-3 text-sm leading-relaxed text-slate-500">
        לכל משימה אפשר לתת כמה עדיפויות שרוצים. הסדר כאן קובע מה קודם למה: גוררים כדי לשנות. ״זבנג וגמרנו״ תמיד ראשון, ו״כשבארץ יתעוררו״ גוברת על שאר
        הצבעים באותה משימה.
      </p>

      <div className="mb-4 space-y-1.5">
        {top && (
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
            <span className="h-4 w-4 shrink-0 rounded-full" style={{ background: top.color }} />
            <span className="flex-1 text-[0.9375rem]">{top.name}</span>
            <span className="text-xs text-slate-400">תמיד ראשון</span>
          </div>
        )}
        <DndContext id="priorities" sensors={sensors} collisionDetection={closestCenter} modifiers={[lockX]} onDragEnd={onDragEnd}>
          <SortableContext items={movable.map((d) => d.id)} strategy={verticalListSortingStrategy}>
            {movable.map((d) => (
              <PriorityRow key={d.id} def={d} onUpdate={update} onToast={toast} />
            ))}
          </SortableContext>
        </DndContext>
        <div className="flex items-center gap-2 rounded-xl border border-dashed border-slate-200 px-3 py-2 text-sm text-slate-400">
          <span className="h-4 w-4 shrink-0 rounded-full" style={{ background: "#9ca3af" }} />
          בלי עדיפות — תמיד אחרון
        </div>
      </div>

      <Field label="עדיפות חדשה">
        <div className="flex items-center gap-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && add()}
            dir="auto"
            placeholder="שם העדיפות"
            className="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-2 text-[1rem] outline-none focus:border-slate-500"
          />
          <button type="button" onClick={add} className="shrink-0 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white">
            הוסף
          </button>
        </div>
        <Palette value={color} onChange={setColor} />
      </Field>
    </Modal>
  );
}

function Palette({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {SPACE_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          onClick={() => onChange(c)}
          aria-label={c}
          aria-pressed={value === c}
          className={cn("h-7 w-7 rounded-full ring-offset-2", value === c && "ring-2 ring-slate-900")}
          style={{ background: c }}
        />
      ))}
    </div>
  );
}

function PriorityRow({
  def,
  onUpdate,
  onToast,
}: {
  def: PriorityDef;
  onUpdate: (id: string, patch: Partial<Pick<PriorityDef, "name" | "color">>) => void;
  onToast: (text: string) => void;
}) {
  const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({ id: def.id });
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(def.name);
  const [confirm, setConfirm] = useState(false);

  function commitName() {
    const n = draft.trim().slice(0, 40);
    if (!n) {
      setDraft(def.name);
      onToast("השם לא יכול להיות ריק");
      return;
    }
    if (n !== def.name) onUpdate(def.id, { name: n });
  }

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn("rounded-xl border border-slate-200 bg-white", isDragging && "relative z-10 opacity-90 shadow-lg")}
    >
      <div className="flex items-center gap-2 px-3 py-2">
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label="גרור כדי לשנות סדר"
          className="shrink-0 cursor-grab touch-none select-none px-1 text-lg leading-none text-slate-300"
        >
          ⠿
        </button>
        <button
          type="button"
          onClick={() => !def.builtin && setOpen((o) => !o)}
          aria-label={def.builtin ? def.name : "שינוי צבע"}
          className="h-5 w-5 shrink-0 rounded-full"
          style={{ background: def.color }}
        />
        {def.builtin ? (
          <span className="min-w-0 flex-1 truncate text-[0.9375rem]">{def.name}</span>
        ) : (
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitName}
            onKeyDown={(e) => e.key === "Enter" && (e.currentTarget.blur(), undefined)}
            dir="auto"
            className="min-w-0 flex-1 rounded-md border border-transparent px-1 py-0.5 text-[0.9375rem] outline-none hover:border-slate-200 focus:border-slate-400"
          />
        )}
        {def.builtin ? (
          <span className="text-xs text-slate-400">{def.id === "pink" ? "גוברת על צבעים אחרים" : "מובנית"}</span>
        ) : confirm ? (
          <span className="flex items-center gap-1 text-sm">
            <span className="text-slate-500">למחוק מכל המשימות?</span>
            <button type="button" onClick={() => deletePriority(def.id)} className="rounded-lg bg-red-600 px-2.5 py-1 text-white">
              כן
            </button>
            <button type="button" onClick={() => setConfirm(false)} className="rounded-lg border border-slate-300 px-2.5 py-1">
              לא
            </button>
          </span>
        ) : (
          <button type="button" onClick={() => setConfirm(true)} aria-label="מחק עדיפות" className="px-1 text-slate-400 hover:text-red-600">
            🗑
          </button>
        )}
      </div>
      {open && !def.builtin && (
        <div className="border-t border-slate-100 px-3 pb-2">
          <Palette value={def.color} onChange={(c) => onUpdate(def.id, { color: c })} />
        </div>
      )}
    </div>
  );
}
