"use client";

import { THOUGHTS_NOTES } from "@/lib/notes";
import { NotesPanel } from "./NotesPanel";

/** "הגיגים ומחשבות": a free-writing place made of the same notes as everywhere else (several notes, rich text, synced), tied to no space. */
export function ThoughtsView() {
  return (
    <div>
      <h1 className="text-2xl font-bold text-slate-900">💭 הגיגים ומחשבות</h1>
      <p className="mb-5 mt-1 text-sm text-slate-500">מקום לכתוב בו הכול, בלי סדר ובלי משימות.</p>
      <NotesPanel spaceId={THOUGHTS_NOTES} />
    </div>
  );
}
