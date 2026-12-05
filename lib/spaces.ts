/** Palette for spaces. Deliberately not the traffic-light colours, which belong to priorities. */
export const SPACE_COLORS = [
  "#0d9488", // teal
  "#4f46e5", // indigo
  "#ea580c", // orange
  "#db2777", // magenta
  "#0891b2", // cyan
  "#65a30d", // lime
  "#7c3aed", // violet
  "#b45309", // brown
  "#475569", // slate
  "#be123c", // crimson
];

/** Fixed ids so the server seed and any offline client agree and never duplicate. */
export const DEFAULT_SPACES = [
  { id: "space-home", name: "בית", color: SPACE_COLORS[0], sort: 0 },
  { id: "space-work", name: "עבודה", color: SPACE_COLORS[1], sort: 1 },
  { id: "space-growth", name: "העשרה עצמית", color: SPACE_COLORS[2], sort: 2 },
  { id: "space-couple", name: "זוגיות", color: SPACE_COLORS[3], sort: 3 },
  { id: "space-misc", name: "שונות", color: SPACE_COLORS[8], sort: 4 },
];
