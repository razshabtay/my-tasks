"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";

/** Free-form note; saved automatically (and offline) half a second after you stop typing, and when you leave. */
export function NoteEditor({ initial, onSave, placeholder, tint, tintStyle }: { initial: string; onSave: (text: string) => void; placeholder?: string; tint?: string; tintStyle?: CSSProperties }) {
  const [text, setText] = useState(initial);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(text);
  const save = useRef(onSave);
  useEffect(() => {
    latest.current = text;
    save.current = onSave;
  });

  // flush a pending edit when leaving the tab
  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current);
        save.current(latest.current);
      }
    },
    [],
  );

  return (
    <div className="max-w-3xl">
      <textarea
        value={text}
        onChange={(e) => {
          const value = e.target.value;
          setText(value);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => {
            timer.current = null;
            save.current(value);
          }, 500);
        }}
        placeholder={placeholder ?? "כתיבה חופשית: רעיונות, רשימות, כל מה שבא לך…"}
        dir="rtl"
        style={tintStyle}
        className={`min-h-[55vh] w-full resize-y rounded-xl border p-4 text-[0.9375rem] leading-relaxed text-slate-900 outline-none ${tint ?? "border-slate-200 bg-white focus:border-slate-400"}`}
      />
      <div className="mt-1 text-xs text-slate-400">נשמר אוטומטית</div>
    </div>
  );
}
