"use client";

import { useRef, useState } from "react";
import { NEW_TASK_PRIORITY, newTaskDefaults, quickPriorities } from "@/lib/newTask";
import { activeSpaces, createTask, useAppState, usePriorities } from "@/lib/store";
import { cn, useUI } from "./ui";

/**
 * The row at the end of a day's column. Type a title right there and press Enter (or "הוסף"): it is saved as a new task for that day,
 * yellow, in the space the board adds to. The "+" opens the full new-task sheet instead and takes whatever was typed along.
 * The filled coloured dot is the space the task will go to, the hollow ring is its priority; tapping either opens a list to pick another
 * one (for the next task only: after each save they are back to the board's space and to yellow).
 * `due`: the day of the column (null = the undated column).
 */
export function QuickAdd({ due, spaceId }: { due: string | null; spaceId?: string }) {
  const app = useAppState();
  const order = usePriorities();
  const { today, toast, openEditor } = useUI();
  const [text, setText] = useState("");
  const [chosen, setChosen] = useState<string | null>(null); // a space picked by hand; back to the board's own after each save
  const [chosenPrio, setChosenPrio] = useState<string | null>(null); // a priority picked by hand; back to yellow after each save
  const [picking, setPicking] = useState<"space" | "priority" | null>(null); // which list is open (never both)
  const input = useRef<HTMLInputElement>(null);
  const spaces = activeSpaces(app);
  const space = spaces.find((s) => s.id === chosen) ?? spaces.find((s) => s.id === spaceId) ?? spaces[0];
  const prio = order.byId.get(chosenPrio ?? "") ?? order.byId.get(NEW_TASK_PRIORITY);
  const typed = text.trim();

  function reset() {
    setText("");
    setChosen(null);
    setChosenPrio(null);
    setPicking(null);
  }

  function save() {
    if (!typed) return;
    if (!space) {
      toast("צריך לבחור מרחב");
      return;
    }
    const fresh = newTaskDefaults(due, today);
    createTask({ space_id: space.id, title: typed, priorities: quickPriorities(chosenPrio, (id) => order.byId.has(id)), due_date: fresh.due });
    reset();
    input.current?.focus(); // stays open for the next one
  }

  function openFull() {
    openEditor({ kind: "task-new", spaceId: space?.id, due, title: typed || undefined, priority: prio?.id });
    reset();
  }

  function choose(pick: () => void) {
    pick();
    setPicking(null);
    input.current?.focus(); // ready to type
  }

  const toggle = (which: "space" | "priority") => setPicking((cur) => (cur === which ? null : which));

  return (
    <div className="rounded-xl border border-dashed border-slate-300 transition focus-within:border-slate-500 focus-within:bg-white">
      {/* wraps: where the row is too narrow for the field AND the "הוסף" button (a day column on a computer), the button drops to a second line
          instead of squeezing the field to a few letters */}
      <div className="flex flex-wrap items-center gap-0.5 px-1 py-0.5">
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
            } else if (e.key === "Escape") setPicking(null);
          }}
          // 16px or more: Safari on an iPhone zooms into a smaller field when it is touched
          className="h-10 min-w-[8rem] flex-1 bg-transparent px-2 text-base text-slate-900 outline-none placeholder:text-slate-400"
          dir="rtl"
          placeholder="הוסף משימה…"
          aria-label={space ? `הוסף משימה, תישמר במרחב ${space.name}` : "הוסף משימה"}
          enterKeyHint="done"
          autoComplete="off"
        />
        {space && (
          <button
            type="button"
            onClick={() => toggle("space")}
            aria-expanded={picking === "space"}
            aria-label={`מרחב: ${space.name}. לחץ כדי להחליף`}
            title={`תישמר במרחב: ${space.name}`}
            className="flex h-10 shrink-0 items-center gap-0.5 rounded-lg px-1 hover:bg-slate-100"
          >
            <span className="h-3 w-3 rounded-full" style={{ background: space.color }} />
            <span aria-hidden className={cn("text-[0.625rem] leading-none text-slate-400 transition-transform", picking === "space" && "rotate-180")}>
              ▾
            </span>
          </button>
        )}
        {prio && (
          <button
            type="button"
            onClick={() => toggle("priority")}
            aria-expanded={picking === "priority"}
            aria-label={`עדיפות: ${prio.name}. לחץ כדי להחליף`}
            title={`עדיפות: ${prio.name}`}
            className="flex h-10 shrink-0 items-center gap-0.5 rounded-lg px-1 hover:bg-slate-100"
          >
            {/* a ring, like the circle on a task card: a filled dot is always a space, a ring is always a priority */}
            <span className="h-3.5 w-3.5 rounded-full border-[2.5px]" style={{ borderColor: prio.color }} />
            <span aria-hidden className={cn("text-[0.625rem] leading-none text-slate-400 transition-transform", picking === "priority" && "rotate-180")}>
              ▾
            </span>
          </button>
        )}
        {typed !== "" && (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()} // a tap on it must not take the focus (and the keyboard) away from the field
            onClick={save}
            className="my-1 ms-auto shrink-0 rounded-full bg-slate-900 px-3.5 py-1.5 text-sm text-white"
          >
            הוסף
          </button>
        )}
      </div>
      {picking === "space" && (
        <div className="flex flex-wrap gap-1.5 px-2.5 pb-2.5 pt-1" role="group" aria-label="בחירת מרחב">
          {spaces.map((s) => {
            const on = s.id === space?.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => choose(() => setChosen(s.id))}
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
      {picking === "priority" && (
        <div className="flex flex-wrap gap-1.5 px-2.5 pb-2.5 pt-1" role="group" aria-label="בחירת עדיפות">
          {order.defs.map((p) => {
            const on = p.id === prio?.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => choose(() => setChosenPrio(p.id))}
                aria-pressed={on}
                title={p.long}
                className={cn(
                  "flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm",
                  on ? "border-slate-900 bg-slate-50 font-semibold text-slate-900" : "border-slate-200 bg-white text-slate-500",
                )}
              >
                <span className="h-3 w-3 rounded-full" style={{ background: p.color }} />
                {p.name}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
