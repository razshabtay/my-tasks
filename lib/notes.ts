import { markdownToPlain } from "./noteMarkdown";
import type { Note, Space } from "./types";

/** The `space_id` of the dashboard's own notes (a real space id is never this). */
export const DASHBOARD_NOTES = "dashboard";

/** The `space_id` of "הגיגים ומחשבות": a free-writing place made of the same notes, not tied to any space. */
export const THOUGHTS_NOTES = "thoughts";
/** Scope of the one fixed "הגיגים" writing page (kept apart from the older separate thoughts notes). */
export const THOUGHTS_PAGE_SCOPE = "thoughts-page";

/** The id the note carried over from a space's (or the dashboard's) old single note gets: the same on every device, so they can never double it. */
export const legacyNoteId = (scope: string) => `note-${scope}`;


/** A note's title is its first line. */
export function noteTitle(text: string): string {
  const line = markdownToPlain(text, false).split("\n").find((l) => l.trim())?.trim() ?? "";
  if (!line) return "פתק חדש";
  return line.length > 60 ? `${line.slice(0, 60)}…` : line;
}

/** The little grey line under the title in the list: what follows the first line (bullets and ticks shown as signs, no Markdown marks). */
export function notePreview(text: string): string {
  const lines = markdownToPlain(text).split("\n");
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

/** How many soft colors there are, and how many notes in a row are guaranteed to all have different ones. */
export const NOTE_COLOR_COUNT = 24;
export const NOTE_COLOR_WINDOW = 20;

/** A stable color slot (0 to NOTE_COLOR_COUNT-1) for a note, from its id: the color it prefers on every device. */
export function noteColorIndex(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h % NOTE_COLOR_COUNT;
}

/** Slots are evenly spaced hues, so two slots next to each other on the wheel look alike. */
const alike = (a: number, b: number) => {
  const d = Math.abs(a - b) % NOTE_COLOR_COUNT;
  return Math.min(d, NOTE_COLOR_COUNT - d) <= 1;
};

/**
 * Colors of the notes in the list, top to bottom. Each note asks for its own pseudo-random color (from its id); it gets it unless one of
 * the 19 notes above already has it (so any 20 notes in a row all differ), then it takes the next free one, preferring one that does not
 * look like the note right above. Past that, colors repeat in a random-looking way. Display only: nothing is stored.
 */
export function noteColors(notes: ReadonlyArray<Pick<Note, "id">>): Map<string, number> {
  const out = new Map<string, number>();
  const recent: number[] = [];
  notes.forEach((n, i) => {
    const want = noteColorIndex(n.id);
    const used = new Set(recent.slice(-(NOTE_COLOR_WINDOW - 1)));
    const prev = i > 0 ? recent[i - 1] : -1;
    const order = Array.from({ length: NOTE_COLOR_COUNT }, (_, k) => (want + k) % NOTE_COLOR_COUNT);
    const c = order.find((x) => !used.has(x) && (prev < 0 || !alike(x, prev))) ?? order.find((x) => !used.has(x)) ?? want;
    out.set(n.id, c);
    recent.push(c);
  });
  return out;
}

/** The look of color slot i as CSS variables: soft pastel (light background, calm border, a stronger border when open, a dot). */
export function noteTheme(i: number): Record<string, string> {
  const h = Math.round((i % NOTE_COLOR_COUNT) * (360 / NOTE_COLOR_COUNT));
  return {
    "--n-bg": `hsl(${h} 75% 94%)`,
    "--n-bd": `hsl(${h} 50% 84%)`,
    "--n-on-bg": `hsl(${h} 70% 89%)`,
    "--n-on-bd": `hsl(${h} 45% 58%)`,
    "--n-dot": `hsl(${h} 55% 66%)`,
  };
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
    const plain = markdownToPlain(n.text, false);
    const lower = plain.toLowerCase();
    if (!words.every((w) => lower.includes(w))) continue;
    const at = lower.indexOf(words[0]);
    const from = Math.max(0, at - 80);
    const slice = plain.slice(from, from + 320).replace(/\s+/g, " ").trim();
    hits.push({
      id: n.id,
      space_id: n.space_id,
      title: noteTitle(n.text),
      excerpt: `${from > 0 ? "…" : ""}${slice}${from + 320 < plain.length ? "…" : ""}`,
      updated_at: n.updated_at,
    });
    if (hits.length >= limit) break;
  }
  return hits;
}
