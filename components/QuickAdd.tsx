"use client";

import { useRef, useState } from "react";
import { newTaskDefaults } from "@/lib/newTask";
import { activeSpaces, createTask, useAppState } from "@/lib/store";
import { cn, useUI } from "./ui";

/**
 * The row at the end of a day's column. Type a title right there and press Enter (or "הוסף"): it is saved as a new task for that day,
 * yellow, in the space the board adds to. The "+" opens the full new-task sheet instead and takes whatever was typed along.
 * The coloured dot is the space the task will go to; tapping it opens the list of spaces to pick another one (for the next task only).
 * `due`: the day of the column (null = the undated column).
 */
export function QuickAdd({ due, spaceId }: { due: string | null; spaceId?: string }) {
  const app = useAppState();
  const { today, toast, openEditor } = useUI();
  const [text, setText] = useState("");
  const [chosen, setChosen] = useState<string | null>(null); // a space picked by hand; back to the board's own after each save
  const [picking, setPicking] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const spaces = activeSpaces(app);
  const space = spaces.find((s) => s.id === chosen) ?? spaces.find((s) => s.id === spaceId) ?? spaces[0];
  const typed = text.trim();

  function save() {
    if (!typed) return;
    if (!space) {
      toast("צריך לבחור מרחב");
      return;
    }
    const fresh = newTaskDefaults(due, today);
    createTask({ space_id: space.id, title: typed, priorities: fresh.priorities, due_date: fresh.due });
    setText("");
    setChosen(null);
    setPicking(false);
    input.current?.focus(); // stays open for the next one
  }

  function openFull() {
    openEditor({ kind: "task-new", spaceId: space?.id, due, title: typed || undefined });
    setText("");
    setChosen(null);
    setPicking(false);
  }

  function choose(id: string) {
    setChosen(id);
    setPicking(false);
    input.current?.focus(); // ready to type
  }

  return (
    <div className="rounded-xl border border-dashed border-slate-300 transition focus-within:border-slate-500 focus-within:bg-white">
      <div className="flex items-center gap-1 px-1 py-0.5">
        <button
          type="button"
          onClick={openFull}
          aria-label="פתח את חלון המשימה המלא"
          title="חלון משימה מלא"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[1.75rem] leading-none text-slate-500 hover:bg-slate-100 hover:text-slate-900"
        >
          +
        </button>
        <span aria-hidden className="my-1.5 w-px self-stretch bg-slate-200" />
        <input
          ref={input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              save();
            } else if (e.key === "Escape") setPicking(false);
          }}
          // 16px or more: Safari on an iPhone zooms into a smaller field when it is touched
          className="h-10 min-w-0 flex-1 bg-transparent px-2 text-base text-slate-900 outline-none placeholder:text-slate-400"
          dir="rtl"
          placeholder="הוסף משימה…"
          aria-label={space ? `הוסף משימה, תישמר במרחב ${space.name}` : "הוסף משימה"}
          enterKeyHint="done"
          autoComplete="off"
        />
        {space && (
          <button
            type="button"
            onClick={() => setPicking((v) => !v)}
            aria-expanded={picking}
            aria-label={`מרחב: ${space.name}. לחץ כדי להחליף`}
            title={`תישמר במרחב: ${space.name}`}
            className="flex h-10 shrink-0 items-center gap-1 rounded-lg px-1.5 hover:bg-slate-100"
          >
            <span className="h-3 w-3 rounded-full" style={{ background: space.color }} />
            <span aria-hidden className={cn("text-[0.625rem] leading-none text-slate-400 transition-transform", picking && "rotate-180")}>
              ▾
            </span>
          </button>
        )}
        {typed !== "" && (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()} // a tap on it must not take the focus (and the keyboard) away from the field
            onClick={save}
            className="shrink-0 rounded-full bg-slate-900 px-3.5 py-1.5 text-sm text-white"
          >
            הוסף
          </button>
        )}
      </div>
      {picking && (
        <div className="flex flex-wrap gap-1.5 px-2.5 pb-2.5 pt-1" role="group" aria-label="בחירת מרחב">
          {spaces.map((s) => {
            const on = s.id === space?.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => choose(s.id)}
                className={cn("flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm", on ? "border-transparent text-white" : "border-slate-300 bg-white text-slate-600")}
                style={on ? { background: s.color } : undefined}
              >
                <span className="h-2 w-2 rounded-full" style={{ background: on ? "white" : s.color }} />
                {s.name}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
