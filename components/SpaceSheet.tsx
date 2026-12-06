"use client";

import { useEffect, useRef, useState } from "react";
import { avoidAutoKeyboard } from "@/lib/device";
import { go } from "@/lib/hooks";
import { SPACE_COLORS } from "@/lib/spaces";
import { createSpace, deleteSpace, tasksOf, updateSpace, useAppState } from "@/lib/store";
import { Field, Modal } from "./Modal";
import { cn, useUI, type EditorTarget } from "./ui";

type Target = Extract<EditorTarget, { kind: "space-new" } | { kind: "space-edit" }>;

export function SpaceSheet({ target }: { target: Target }) {
  const app = useAppState();
  const { closeEditor, toast } = useUI();
  const existing = target.kind === "space-edit" ? app.spaces.find((s) => s.id === target.id && !s.deleted) : undefined;
  const used = new Set(app.spaces.filter((s) => !s.deleted).map((s) => s.color));
  const [name, setName] = useState(existing?.name ?? "");
  const [color, setColor] = useState(existing?.color ?? SPACE_COLORS.find((c) => !used.has(c)) ?? SPACE_COLORS[0]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const taskCount = existing ? tasksOf(existing.id, app).length : 0;
  const nameRef = useRef<HTMLInputElement>(null);

  // ready to type, except on an iPhone or iPad (see TaskSheet: the keyboard would bring up iOS's own arrows-and-check bar)
  useEffect(() => {
    if (!avoidAutoKeyboard()) nameRef.current?.focus();
  }, []);

  function save() {
    const n = name.trim();
    if (!n) {
      toast("צריך לתת שם למרחב");
      return;
    }
    if (existing) {
      updateSpace(existing.id, { name: n, color });
    } else {
      const s = createSpace({ name: n, color });
      go({ name: "space", id: s.id }); // a new space opens straight on its TODO list
    }
    closeEditor();
  }

  return (
    <Modal title={existing ? "עריכת מרחב" : "מרחב חדש"} onClose={closeEditor}>
      <Field label="שם המרחב">
        <input
          ref={nameRef}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && save()}
          dir="auto"
          placeholder="למשל: בית, ספורט, פרויקט…"
          className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-[1rem] outline-none focus:border-slate-500"
        />
      </Field>
      <Field label="צבע">
        <div className="flex flex-wrap gap-2">
          {SPACE_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setColor(c)}
              aria-label={c}
              aria-pressed={color === c}
              className={cn("h-9 w-9 rounded-full ring-offset-2", color === c && "ring-2 ring-slate-900")}
              style={{ background: c }}
            />
          ))}
        </div>
      </Field>
      <div className="mt-6 flex items-center gap-2">
        <button type="button" onClick={save} className="flex-1 rounded-xl bg-slate-900 py-3 font-semibold text-white">
          {existing ? "שמור" : "צור מרחב"}
        </button>
        {existing &&
          (confirmDelete ? (
            <div className="flex items-center gap-1.5 text-sm">
              <span className="text-slate-500">למחוק גם {taskCount} משימות?</span>
              <button
                type="button"
                onClick={() => {
                  deleteSpace(existing.id);
                  closeEditor();
                  go({ name: "dashboard" });
                  toast("המרחב נמחק");
                }}
                className="rounded-lg bg-red-600 px-3 py-2 text-white"
              >
                כן
              </button>
              <button type="button" onClick={() => setConfirmDelete(false)} className="rounded-lg border border-slate-300 px-3 py-2">
                לא
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirmDelete(true)} className="rounded-xl border border-red-200 px-4 py-3 text-red-600">
              מחק
            </button>
          ))}
      </div>
    </Modal>
  );
}
