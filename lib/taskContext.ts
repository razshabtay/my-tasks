export interface TaskContextInput {
  title: string;
  space?: string;
  due?: string | null;
  repeat?: string | null;
  labels?: string[];
  note?: string;
  subtasks?: { title: string; done: boolean }[];
}

/** The max the Botti endpoint accepts (see /api/grok/send). */
export const BOTTI_MAX = 2000;

/**
 * The message sent to Botti from a task: a short description of the task, then what the user wrote. When it is too long, the task's note is
 * shortened first (the user's own words are never cut).
 */
export function taskMessageForBotti(task: TaskContextInput, userText: string): string {
  const ask = userText.trim();
  const build = (note: string) => {
    const lines = [`הקשר: משימה "${task.title.trim()}"`];
    if (task.space) lines.push(`מרחב: ${task.space}`);
    if (task.due) lines.push(`תאריך: ${task.due}`);
    if (task.repeat) lines.push(`חזרה: ${task.repeat}`);
    if (task.labels?.length) lines.push(`תגיות: ${task.labels.map((l) => `#${l}`).join(" ")}`);
    const subs = (task.subtasks ?? []).filter((s) => s.title.trim());
    if (subs.length) lines.push(`תתי־משימות: ${subs.map((s) => `${s.done ? "✓" : "○"} ${s.title.trim()}`).join("; ")}`);
    if (note) lines.push(`הערה: ${note}`);
    return `${lines.join("\n")}\n\nהבקשה שלי: ${ask}`;
  };
  const note = (task.note ?? "").trim();
  let out = build(note);
  if (out.length > BOTTI_MAX) {
    const room = Math.max(0, note.length - (out.length - BOTTI_MAX) - 1);
    out = build(room > 0 ? `${note.slice(0, room)}…` : "");
  }
  return out.slice(0, BOTTI_MAX);
}
