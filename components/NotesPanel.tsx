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
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useEffect, useRef, useState } from "react";
import { noteColors, notePreview, noteTheme, noteTitle } from "@/lib/notes";
import {
  attachmentsOf,
  createNote,
  deleteNote,
  getState,
  notesOf,
  reorderNotes,
  updateNote,
  useAppState,
} from "@/lib/store";
import { shareNote } from "@/lib/shareNote";
import { Attachments } from "./Attachments";
import { NoteEditor } from "./NoteEditor";
import { cn, useUI } from "./ui";

const lockX: Modifier = ({ transform }) => ({ ...transform, x: 0 });

/**
 * The notes of one space (or of the dashboard): a list, newest edit first, and the open note beside it (on a phone: the list first, then
 * the note with a way back). A note's title is its first line. A note left empty is dropped when you leave it, like Apple's Notes.
 */
export function NotesPanel({ spaceId }: { spaceId: string }) {
  const app = useAppState();
  const { toast } = useUI();
  const notes = notesOf(spaceId, app);
  const colors = noteColors(notes);
  const themeOf = (id: string) => noteTheme(colors.get(id) ?? 0);
  // on a wide screen the newest note is open to begin with; on a phone you start from the list
  const [openId, setOpenId] = useState<string | null>(() =>
    typeof window !== "undefined" &&
    window.matchMedia("(min-width: 768px)").matches
      ? (notesOf(spaceId)[0]?.id ?? null)
      : null,
  );
  const [asking, setAsking] = useState(false);
  // mouse: drag after a few pixels; touch: press and hold (so scrolling the list still works)
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 250, tolerance: 8 },
    }),
  );
  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    const ids = notes.map((n) => n.id);
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    if (from >= 0 && to >= 0) reorderNotes(arrayMove(ids, from, to));
  }
  const open = notes.find((n) => n.id === openId);

  // an empty note is dropped once you leave it (after the editor has saved what was typed last)
  const dropIfEmpty = (id: string | null) => {
    if (!id) return;
    setTimeout(() => {
      const n = getState().notes.find((x) => x.id === id);
      if (
        n &&
        !n.deleted &&
        !n.text.trim() &&
        !attachmentsOf(id, getState()).length
      )
        deleteNote(id);
    }, 0);
  };
  const openRef = useRef(openId);
  useEffect(() => {
    openRef.current = openId;
  });
  useEffect(() => () => dropIfEmpty(openRef.current), []);

  function show(id: string | null) {
    if (id !== openId) dropIfEmpty(openId);
    setAsking(false);
    setOpenId(id);
  }

  function add() {
    dropIfEmpty(openId);
    setAsking(false);
    setOpenId(createNote(spaceId).id);
  }

  return (
    <div className="md:flex md:items-start md:gap-4">
      <aside className={cn("md:w-64 md:shrink-0", open && "hidden md:block")}>
        <button
          type="button"
          onClick={add}
          className="mb-3 w-full rounded-xl fx-note-btn bg-gradient-to-l from-violet-600 via-rose-500 to-amber-500 px-4 py-2.5 text-sm font-semibold text-white shadow-sm"
        >
          + פתק חדש
        </button>
        {notes.length === 0 ? (
          <div className="rounded-xl border border-dashed border-violet-300 bg-violet-50 p-6 text-center text-sm text-violet-700">
            אין פתקים עדיין. לחץ על ״פתק חדש״ כדי להתחיל.
          </div>
        ) : (
          <DndContext
            id={`notes-${spaceId}`}
            sensors={sensors}
            collisionDetection={closestCenter}
            modifiers={[lockX]}
            onDragEnd={onDragEnd}
          >
            <SortableContext
              items={notes.map((n) => n.id)}
              strategy={verticalListSortingStrategy}
            >
              <ul className="space-y-1.5">
                {notes.map((n, i) => (
                  <SortableNote
                    key={n.id}
                    id={n.id}
                    delay={Math.min(i, 8) * 45}
                  >
                    <button
                      type="button"
                      onClick={() => show(n.id)}
                      aria-current={n.id === openId}
                      style={themeOf(n.id)}
                      className={cn(
                        "block w-full select-none rounded-xl border px-3 py-2.5 text-start transition [-webkit-touch-callout:none]",
                        n.id === openId
                          ? "border-[var(--n-on-bd)] bg-[var(--n-on-bg)]"
                          : "border-[var(--n-bd)] bg-[var(--n-bg)] hover:brightness-95",
                      )}
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className={cn(
                            "h-2.5 w-2.5 shrink-0 rounded-full",
                            "bg-[var(--n-dot)]",
                            n.id === openId && "fx-dot-pulse",
                          )}
                        />
                        <span className="truncate text-sm font-semibold text-slate-900">
                          {noteTitle(n.text)}
                        </span>
                      </div>
                      <div className="mt-0.5 flex gap-2 ps-[1.125rem] text-xs text-slate-600">
                        <span className="truncate">{notePreview(n.text)}</span>
                      </div>
                    </button>
                  </SortableNote>
                ))}
              </ul>
            </SortableContext>
          </DndContext>
        )}
      </aside>

      <section className={cn("min-w-0 flex-1", !open && "hidden md:block")}>
        {open ? (
          <div key={open.id} className="fx-pad-in">
            <div className="mb-2 flex max-w-3xl items-center gap-2">
              <button
                type="button"
                onClick={() => show(null)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-600 md:hidden"
              >
                → כל הפתקים
              </button>
              <div className="ms-auto flex items-center gap-2">
                {asking ? (
                  <>
                    <span className="text-sm text-slate-600">למחוק?</span>
                    <button
                      type="button"
                      onClick={() => {
                        const id = open.id;
                        setAsking(false);
                        setOpenId(null);
                        deleteNote(id);
                      }}
                      className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-semibold text-white"
                    >
                      כן, מחק
                    </button>
                    <button
                      type="button"
                      onClick={() => setAsking(false)}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-600"
                    >
                      לא
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={async () => {
                        const r = await shareNote(
                          open.id,
                          getState().notes.find((n) => n.id === open.id)
                            ?.text ?? open.text,
                        );
                        if (r === "copied") toast("הפתק הועתק ללוח");
                        else if (r === "failed")
                          toast("לא הצלחתי לשתף את הפתק");
                      }}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-600 hover:text-indigo-700"
                    >
                      ↗ שתף
                    </button>
                    <button
                      type="button"
                      onClick={() => setAsking(true)}
                      aria-label="מחיקת הפתק (יבוקש אישור)"
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-500 hover:text-red-600"
                    >
                      🗑 מחק
                    </button>
                  </>
                )}
              </div>
            </div>
            <NoteEditor
              key={open.id}
              tint="border-[var(--n-on-bd)] bg-[var(--n-bg)]"
              tintStyle={themeOf(open.id)}
              initial={open.text}
              onSave={(text) => updateNote(open.id, text)}
            />
            <div className="mt-3 max-w-3xl">
              <Attachments key={open.id} taskId={open.id} files />
            </div>
          </div>
        ) : (
          <div className="hidden rounded-xl border border-dashed border-violet-300 bg-violet-50 p-10 text-center text-violet-400 md:block">
            בחר פתק מהרשימה, או צור פתק חדש.
          </div>
        )}
      </section>
    </div>
  );
}

function SortableNote({
  id,
  delay,
  children,
}: {
  id: string;
  delay: number;
  children: React.ReactNode;
}) {
  const { setNodeRef, listeners, transform, transition, isDragging } =
    useSortable({ id });
  return (
    <li
      ref={setNodeRef}
      {...listeners}
      style={{
        transform: CSS.Translate.toString(transform),
        transition,
        animationDelay: `${delay}ms`,
      }}
      className={cn(
        "fx-card-in",
        isDragging && "relative z-20 opacity-90 shadow-lg",
      )}
    >
      {children}
    </li>
  );
}
