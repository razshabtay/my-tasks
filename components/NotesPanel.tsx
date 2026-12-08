"use client";

import { useEffect, useRef, useState } from "react";
import { toDateStr, formatShort } from "@/lib/dates";
import { notePreview, noteTitle } from "@/lib/notes";
import { createNote, deleteNote, getState, notesOf, updateNote, useAppState } from "@/lib/store";
import { NoteEditor } from "./NoteEditor";
import { cn, useUI } from "./ui";

/** An edit date for the list ("" for a note carried over from the old single note, which has no real date). */
function when(ms: number, today: string): string {
  return ms < 1e11 ? "" : formatShort(toDateStr(new Date(ms)), today);
}

/**
 * The notes of one space (or of the dashboard): a list, newest edit first, and the open note beside it (on a phone: the list first, then
 * the note with a way back). A note's title is its first line. A note left empty is dropped when you leave it, like Apple's Notes.
 */
export function NotesPanel({ spaceId }: { spaceId: string }) {
  const app = useAppState();
  const { today } = useUI();
  const notes = notesOf(spaceId, app);
  // on a wide screen the newest note is open to begin with; on a phone you start from the list
  const [openId, setOpenId] = useState<string | null>(() =>
    typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches ? (notesOf(spaceId)[0]?.id ?? null) : null,
  );
  const [asking, setAsking] = useState(false);
  const open = notes.find((n) => n.id === openId);

  // an empty note is dropped once you leave it (after the editor has saved what was typed last)
  const dropIfEmpty = (id: string | null) => {
    if (!id) return;
    setTimeout(() => {
      const n = getState().notes.find((x) => x.id === id);
      if (n && !n.deleted && !n.text.trim()) deleteNote(id);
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
          className="mb-3 w-full rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-sm"
        >
          + פתק חדש
        </button>
        {notes.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
            אין פתקים עדיין. לחץ על ״פתק חדש״ כדי להתחיל.
          </div>
        ) : (
          <ul className="space-y-1.5">
            {notes.map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  onClick={() => show(n.id)}
                  aria-current={n.id === openId}
                  className={cn(
                    "block w-full rounded-xl border px-3 py-2.5 text-start transition",
                    n.id === openId ? "border-slate-900 bg-slate-50" : "border-slate-200 bg-white hover:border-slate-300",
                  )}
                >
                  <div className="truncate text-sm font-semibold text-slate-900">{noteTitle(n.text)}</div>
                  <div className="mt-0.5 flex gap-2 text-xs text-slate-500">
                    {when(n.updated_at, today) && <span className="shrink-0">{when(n.updated_at, today)}</span>}
                    <span className="truncate">{notePreview(n.text)}</span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>

      <section className={cn("min-w-0 flex-1", !open && "hidden md:block")}>
        {open ? (
          <>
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
                    <button type="button" onClick={() => setAsking(false)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-600">
                      לא
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setAsking(true)}
                    aria-label="מחיקת הפתק (יבוקש אישור)"
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-500 hover:text-red-600"
                  >
                    🗑 מחק
                  </button>
                )}
              </div>
            </div>
            <NoteEditor key={open.id} initial={open.text} onSave={(text) => updateNote(open.id, text)} />
          </>
        ) : (
          <div className="hidden rounded-xl border border-dashed border-slate-300 p-10 text-center text-slate-400 md:block">
            בחר פתק מהרשימה, או צור פתק חדש.
          </div>
        )}
      </section>
    </div>
  );
}
