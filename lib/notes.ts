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
