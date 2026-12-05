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
import { SortableContext, arrayMove, rectSortingStrategy, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { ReactNode } from "react";
import { reorderSpaces } from "@/lib/store";
import type { Space } from "@/lib/types";
import { cn } from "./ui";

const lockY: Modifier = ({ transform }) => ({ ...transform, y: 0 });
const lockX: Modifier = ({ transform }) => ({ ...transform, x: 0 });

/**
 * Lets the user drag spaces to change their order (saved in `sort` and synced).
 * Mouse: drag after moving a few pixels. Touch: press and hold, so normal scrolling still works.
 * The direction only decides which axis the dragged item is locked to.
 */
export function SortableSpaces({
  spaces,
  direction,
  itemClassName,
  children,
}: {
  spaces: Space[];
  direction: "vertical" | "horizontal";
  itemClassName?: string;
  children: (space: Space) => ReactNode;
}) {
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    const ids = spaces.map((s) => s.id);
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    if (from < 0 || to < 0) return;
    reorderSpaces(arrayMove(ids, from, to));
  }

  return (
    <DndContext
      id={`spaces-${direction}`}
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[direction === "vertical" ? lockX : lockY]}
      onDragEnd={onDragEnd}
    >
      <SortableContext items={spaces.map((s) => s.id)} strategy={rectSortingStrategy}>
        {spaces.map((s) => (
          <SortableItem key={s.id} id={s.id} className={itemClassName}>
            {children(s)}
          </SortableItem>
        ))}
      </SortableContext>
    </DndContext>
  );
}

function SortableItem({ id, className, children }: { id: string; className?: string; children: ReactNode }) {
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({ id });
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        "select-none [-webkit-touch-callout:none]",
        isDragging && "relative z-20 opacity-90 shadow-lg",
        className,
      )}
    >
      {children}
    </div>
  );
}
