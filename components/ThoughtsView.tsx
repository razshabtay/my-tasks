"use client";

import { useState } from "react";
import { THOUGHTS_NOTES, THOUGHTS_PAGE_SCOPE } from "@/lib/notes";
import { notesOf, saveFixedNote, useAppState } from "@/lib/store";
import { NoteEditor } from "./NoteEditor";
import { NotesPanel } from "./NotesPanel";

/** The single page every device writes on (fixed id, so it syncs as one note). */
export const THOUGHTS_PAGE_ID = "thoughts-page";

/**
 * "הגיגים ומחשבות": one big page that is always open for writing (no new note to open): routine, thoughts, lists. Notes written here
 * before this page existed stay available underneath.
 */
export function ThoughtsView() {
  const app = useAppState();
  const [showOld, setShowOld] = useState(false);
  const page = app.notes.find((n) => n.id === THOUGHTS_PAGE_ID && !n.deleted);
  const old = notesOf(THOUGHTS_NOTES, app);
  return (
    <div>
      <h1 className="text-2xl font-bold text-slate-900">💭 הגיגים ומחשבות</h1>
      <p className="mb-4 mt-1 text-sm text-slate-500">דף אחד פתוח תמיד: כותבים ישר, בלי לפתוח פתק. השגרה, המחשבות, הרשימות.</p>
      {app.ready && (
        <NoteEditor
          initial={page?.text ?? ""}
          onSave={(t) => saveFixedNote(THOUGHTS_PAGE_ID, THOUGHTS_PAGE_SCOPE, t)}
          placeholder="כתוב כאן… שגרה, הגיגים, מה שבא לך"
          tint="border-amber-200 bg-amber-50/60 focus:border-amber-400"
          tall
        />
      )}
      {old.length > 0 && (
        <div className="mt-8">
          <button type="button" onClick={() => setShowOld((v) => !v)} className="text-sm font-medium text-slate-600 underline">
            {showOld ? "הסתר" : "הצג"} פתקים קודמים ({old.length})
          </button>
          {showOld && (
            <div className="mt-3">
              <NotesPanel spaceId={THOUGHTS_NOTES} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** A small always-visible writing box (same page as "הגיגים ומחשבות"), shown in the sidebar right under its button. */
export function ThoughtsMini() {
  const app = useAppState();
  const page = app.notes.find((n) => n.id === THOUGHTS_PAGE_ID && !n.deleted);
  if (!app.ready) return null;
  return (
    <div className="px-1 pt-1 text-sm">
      <NoteEditor
        initial={page?.text ?? ""}
        onSave={(t) => saveFixedNote(THOUGHTS_PAGE_ID, THOUGHTS_PAGE_SCOPE, t)}
        placeholder="כתוב כאן ישר…"
        tint="border-amber-200 bg-amber-50/60 focus:border-amber-400"
        compact
      />
    </div>
  );
}
