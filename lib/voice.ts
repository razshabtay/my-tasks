"use client";

import { idbDelete, idbGetAll, idbPut } from "./client-db";
import { getState, updateTask } from "./store";

export const PENDING_TITLE = "🎤 ממתין לתמלול…";

export type VoiceField = "title" | "note";

interface VoiceRow {
  id: string;
  taskId: string;
  field: VoiceField;
  wav: Blob;
  created: number;
}

/** Sends a WAV to the server and returns the Hebrew text. Throws a readable Error on failure. */
export async function transcribe(wav: Blob): Promise<string> {
  const res = await fetch("/api/transcribe", { method: "POST", headers: { "Content-Type": "audio/wav" }, body: wav });
  const json = (await res.json().catch(() => null)) as { text?: string; error?: string } | null;
  if (!res.ok) throw new Error(json?.error ?? "התמלול נכשל");
  return (json?.text ?? "").trim();
}

/** Offline: keep the recording on the device; it is transcribed into the task when the connection is back. */
export async function queueVoice(wav: Blob, taskId: string, field: VoiceField): Promise<void> {
  await idbPut("voice", { id: crypto.randomUUID(), taskId, field, wav, created: Date.now() } satisfies VoiceRow);
}

let running = false;

export async function processVoiceQueue(): Promise<void> {
  if (running || !navigator.onLine) return;
  running = true;
  try {
    const rows = (await idbGetAll<VoiceRow>("voice")).sort((a, b) => a.created - b.created);
    for (const row of rows) {
      const task = getState().tasks.find((t) => t.id === row.taskId && !t.deleted);
      if (!task) {
        await idbDelete("voice", row.id); // the task was never saved or was deleted
        continue;
      }
      let text: string;
      try {
        text = await transcribe(row.wav);
      } catch {
        break; // still offline / server problem: try again later
      }
      const cur = getState().tasks.find((t) => t.id === row.taskId)!;
      if (row.field === "title") {
        const base = cur.title.startsWith(PENDING_TITLE) ? cur.title.slice(PENDING_TITLE.length).trim() : cur.title;
        const title = [base, text].filter(Boolean).join(" ") || "הקלטה ללא דיבור";
        updateTask(cur.id, { title });
      } else if (text) {
        updateTask(cur.id, { note: cur.note ? `${cur.note}\n${text}` : text });
      }
      await idbDelete("voice", row.id);
    }
  } finally {
    running = false;
  }
}
