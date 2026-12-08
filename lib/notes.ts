import type { Note, Space } from "./types";

/** The `space_id` of the dashboard's own notes (a real space id is never this). */
export const DASHBOARD_NOTES = "dashboard";

/** The id the note carried over from a space's (or the dashboard's) old single note gets: the same on every device, so they can never double it. */
export const legacyNoteId = (scope: string) => `note-${scope}`;

const firstLine = (text: string) => text.split("\n").find((l) => l.trim())?.trim() ?? "";

/** A note's title is its first line. */
export function noteTitle(text: string): string {
  const line = firstLine(text);
  if (!line) return "פתק חדש";
  return line.length > 60 ? `${line.slice(0, 60)}…` : line;
}

/** The little grey line under the title in the list: what follows the first line. */
export function notePreview(text: string): string {
  const lines = text.split("\n");
  const i = lines.findIndex((l) => l.trim());
  if (i < 0) return "";
  const rest = lines.slice(i + 1).join(" ").replace(/\s+/g, " ").trim();
  return rest.length > 80 ? `${rest.slice(0, 80)}…` : rest;
}

/**
 * The list order: notes not placed by hand (sort 0 or missing: new ones) first, newest edit first; then the hand-placed ones in the order the
 * user gave them. Editing a placed note does not move it.
 */
export function sortNotes(notes: readonly Note[]): Note[] {
  return [...notes].sort((a, b) => {
    const pa = a.sort ?? 0;
    const pb = b.sort ?? 0;
    if (!pa && !pb) return b.updated_at - a.updated_at;
    if (!pa) return -1;
    if (!pb) return 1;
    return pa - pb || b.updated_at - a.updated_at;
  });
}

/**
 * The notes to create for the old single notes (a space's `note`, the dashboard's `dashboardNote` setting) that have no note yet.
 * Ids are fixed per space and `updated_at` is the lowest possible: if another device already carried the same text over and then edited
 * it, that newer edit always wins the sync. A note that exists, even a deleted one, is never made again.
 */
export function legacyNotes(
  spaces: ReadonlyArray<Pick<Space, "id" | "note" | "deleted">>,
  dashboardText: string,
  existingIds: ReadonlySet<string>,
): Note[] {
  const make = (scope: string, text: string): Note[] =>
    text.trim() && !existingIds.has(legacyNoteId(scope))
      ? [{ id: legacyNoteId(scope), space_id: scope, text, created_at: 1, updated_at: 1, deleted: false }]
      : [];
  return [...spaces.filter((s) => !s.deleted).flatMap((s) => make(s.id, s.note)), ...make(DASHBOARD_NOTES, dashboardText)];
}

/** A stable color slot (0-5) for a note, from its id, so a note keeps its color on every device. */
export function noteColorIndex(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h % 6;
}

/**
 * Colors of the notes in the list, top to bottom: each note's own pseudo-random color (from its id, so it is stable), moved on to
 * another one when it would equal the color of the note above it. Display only: nothing is stored.
 */
export function noteColors(notes: ReadonlyArray<Pick<Note, "id">>): Map<string, number> {
  const out = new Map<string, number>();
  let prev = -1;
  for (const n of notes) {
    let c = noteColorIndex(n.id);
    if (c === prev) c = (c + 1 + (noteColorIndex(`${n.id}~`) % 5)) % 6; // a different one of the other five
    out.set(n.id, c);
    prev = c;
  }
  return out;
}

export interface NoteMatch {
  id: string;
  space_id: string;
  title: string;
  /** A stretch of the text around the first match (or the start of the note). */
  excerpt: string;
  updated_at: number;
}

/** Notes whose text contains every word of `query` (any case), newest edit first, with an excerpt around the first hit. */
export function searchNotes(notes: readonly Note[], query: string, limit = 10): NoteMatch[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const hits: NoteMatch[] = [];
  for (const n of [...notes].sort((a, b) => b.updated_at - a.updated_at)) {
    if (n.deleted) continue;
    const lower = n.text.toLowerCase();
    if (!words.every((w) => lower.includes(w))) continue;
    const at = lower.indexOf(words[0]);
    const from = Math.max(0, at - 80);
    const slice = n.text.slice(from, from + 320).replace(/\s+/g, " ").trim();
    hits.push({
      id: n.id,
      space_id: n.space_id,
      title: noteTitle(n.text),
      excerpt: `${from > 0 ? "…" : ""}${slice}${from + 320 < n.text.length ? "…" : ""}`,
      updated_at: n.updated_at,
    });
    if (hits.length >= limit) break;
  }
  return hits;
}
