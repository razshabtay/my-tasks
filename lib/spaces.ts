/**
 * Palette for spaces. Deliberately not the traffic-light colours, which belong to priorities.
 * The first five are the "gemstones" palette (chosen by Raz on 2026-12-08): plum, blue, jade, coral, ochre. They are far apart from each
 * other even as a small dot; the rest are spare colours in the same soft family for a sixth space and more.
 */
export const SPACE_COLORS = [
  "#7a3fa8", // plum
  "#3f7fe0", // blue
  "#0b9a82", // jade
  "#ee5560", // coral
  "#a0720a", // ochre
  "#d9438c", // pink
  "#0d96e0", // sky
  "#e2792b", // orange
  "#5b6472", // slate
  "#75990a", // olive
];

/** Fixed ids so the server seed and any offline client agree and never duplicate. */
export const DEFAULT_SPACES = [
  { id: "space-home", name: "בית", color: SPACE_COLORS[0], sort: 0 },
  { id: "space-work", name: "עבודה", color: SPACE_COLORS[1], sort: 1 },
  { id: "space-growth", name: "העשרה עצמית", color: SPACE_COLORS[2], sort: 2 },
  { id: "space-couple", name: "זוגיות", color: SPACE_COLORS[3], sort: 3 },
  { id: "space-misc", name: "שונות", color: SPACE_COLORS[4], sort: 4 },
];

/**
 * The first palette (violet, indigo, orange, magenta, slate) and the colour each of its colours becomes in the current one.
 * Raz's spaces carry the old colours, so they are matched by colour (his "אישי" has a random id, not a fixed one).
 */
const OLD_TO_NEW: Record<string, string> = {
  "#7c3aed": "#7a3fa8",
  "#4f46e5": "#3f7fe0",
  "#ea580c": "#0b9a82",
  "#db2777": "#ee5560",
  "#475569": "#a0720a",
};

/**
 * Which live spaces still wear an old colour and what to paint them. Run on every load: once a space is repainted it no longer matches,
 * so it settles by itself, on every device, and a colour picked by hand from the current palette is never touched.
 */
export function recolorUpdates(spaces: ReadonlyArray<{ id: string; color: string; deleted: boolean }>): { id: string; color: string }[] {
  return spaces.flatMap((s) => {
    const next = s.deleted ? undefined : OLD_TO_NEW[s.color.toLowerCase()];
    return next ? [{ id: s.id, color: next }] : [];
  });
}
