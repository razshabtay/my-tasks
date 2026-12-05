"use client";

import { DAY_LONG, DAY_SHORT, parseDate, weekday } from "@/lib/dates";
import { describeRepeat } from "@/lib/recurrence";
import type { Repeat } from "@/lib/types";
import { cn } from "./ui";

interface Props {
  value: Repeat | null;
  onChange: (r: Repeat | null) => void;
  /** the task's due date; recurrence is anchored on it */
  due: string | null;
  today: string;
}

const UNIT_LABEL: Record<Repeat["unit"], [string, string]> = {
  day: ["יום", "ימים"],
  week: ["שבוע", "שבועות"],
  month: ["חודש", "חודשים"],
  year: ["שנה", "שנים"],
};

export function RepeatPicker({ value, onChange, due, today }: Props) {
  const anchor = due ?? today;
  const a = parseDate(anchor);

  const presets: { label: string; make: () => Repeat | null; active: boolean }[] = [
    { label: "ללא", make: () => null, active: value === null },
    {
      label: "כל יום",
      make: () => ({ unit: "day", interval: 1 }),
      active: value?.unit === "day" && value.interval === 1,
    },
    {
      label: "ימי עבודה (א׳–ה׳)",
      make: () => ({ unit: "week", interval: 1, weekdays: [0, 1, 2, 3, 4] }),
      active: value?.unit === "week" && value.interval === 1 && (value.weekdays?.length ?? 0) === 5,
    },
    {
      label: "כל שבוע",
      make: () => ({ unit: "week", interval: 1, weekdays: [weekday(anchor)] }),
      active: value?.unit === "week" && value.interval === 1 && (value.weekdays?.length ?? 0) !== 5,
    },
    {
      label: "כל חודש",
      make: () => ({ unit: "month", interval: 1, monthMode: "date", dayOfMonth: a.d }),
      active: value?.unit === "month" && value.interval === 1,
    },
    {
      label: "כל שנה",
      make: () => ({ unit: "year", interval: 1 }),
      active: value?.unit === "year" && value.interval === 1,
    },
  ];

  function patch(p: Partial<Repeat>) {
    if (value) onChange({ ...value, ...p });
  }

  function setUnit(unit: Repeat["unit"]) {
    if (!value) return;
    const next: Repeat = { unit, interval: value.interval, end: value.end };
    if (unit === "week") next.weekdays = [weekday(anchor)];
    if (unit === "month") {
      next.monthMode = "date";
      next.dayOfMonth = a.d;
    }
    onChange(next);
  }

  const end = value?.end ?? { type: "never" as const };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {presets.map((p) => (
          <button
            key={p.label}
            type="button"
            onClick={() => onChange(p.make())}
            className={cn(
              "rounded-full border px-3 py-1 text-sm",
              p.active ? "border-indigo-600 bg-indigo-600 text-white" : "border-slate-300 bg-white text-slate-600",
            )}
          >
            {p.label}
          </button>
        ))}
      </div>

      {value && (
        <div className="space-y-3 rounded-xl bg-slate-50 p-3">
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
            <span>כל</span>
            <input
              type="number"
              min={1}
              max={365}
              value={value.interval}
              onChange={(e) => patch({ interval: Math.max(1, Math.min(365, Number(e.target.value) || 1)) })}
              className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-center"
              aria-label="כל כמה"
            />
            <select
              value={value.unit}
              onChange={(e) => setUnit(e.target.value as Repeat["unit"])}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1"
              aria-label="יחידת זמן"
            >
              {(Object.keys(UNIT_LABEL) as Repeat["unit"][]).map((u) => (
                <option key={u} value={u}>
                  {UNIT_LABEL[u][value.interval === 1 ? 0 : 1]}
                </option>
              ))}
            </select>
          </div>

          {value.unit === "week" && (
            <div className="flex gap-1.5">
              {DAY_SHORT.map((d, i) => {
                const on = (value.weekdays?.length ? value.weekdays : [weekday(anchor)]).includes(i);
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={on}
                    onClick={() => {
                      const cur = value.weekdays?.length ? value.weekdays : [weekday(anchor)];
                      const next = on ? cur.filter((x) => x !== i) : [...cur, i].sort();
                      patch({ weekdays: next.length ? next : cur });
                    }}
                    className={cn(
                      "h-9 w-9 rounded-full border text-sm",
                      on ? "border-indigo-600 bg-indigo-600 text-white" : "border-slate-300 bg-white text-slate-600",
                    )}
                  >
                    {d}
                  </button>
                );
              })}
            </div>
          )}

          {value.unit === "month" && (
            <div className="space-y-2 text-sm text-slate-700">
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  checked={(value.monthMode ?? "date") === "date"}
                  onChange={() => patch({ monthMode: "date", dayOfMonth: value.dayOfMonth ?? a.d })}
                />
                בתאריך
                <input
                  type="number"
                  min={1}
                  max={31}
                  value={value.dayOfMonth ?? a.d}
                  onChange={(e) =>
                    patch({ monthMode: "date", dayOfMonth: Math.max(1, Math.min(31, Number(e.target.value) || 1)) })
                  }
                  className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-center"
                />
                בחודש
              </label>
              <label className="flex flex-wrap items-center gap-2">
                <input
                  type="radio"
                  checked={value.monthMode === "nth"}
                  onChange={() => patch({ monthMode: "nth", nth: value.nth ?? 1, nthWeekday: value.nthWeekday ?? weekday(anchor) })}
                />
                ביום
                <select
                  value={value.nthWeekday ?? weekday(anchor)}
                  onChange={(e) => patch({ monthMode: "nth", nthWeekday: Number(e.target.value), nth: value.nth ?? 1 })}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1"
                >
                  {DAY_LONG.map((d, i) => (
                    <option key={d} value={i}>
                      {d}
                    </option>
                  ))}
                </select>
                <select
                  value={value.nth ?? 1}
                  onChange={(e) => patch({ monthMode: "nth", nth: Number(e.target.value), nthWeekday: value.nthWeekday ?? weekday(anchor) })}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1"
                >
                  <option value={1}>הראשון</option>
                  <option value={2}>השני</option>
                  <option value={3}>השלישי</option>
                  <option value={4}>הרביעי</option>
                  <option value={-1}>האחרון</option>
                </select>
                בחודש
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" checked={value.monthMode === "last"} onChange={() => patch({ monthMode: "last" })} />
                ביום האחרון בחודש
              </label>
            </div>
          )}

          <div className="space-y-2 border-t border-slate-200 pt-3 text-sm text-slate-700">
            <div className="font-medium">סיום</div>
            <label className="flex items-center gap-2">
              <input type="radio" checked={end.type === "never"} onChange={() => patch({ end: { type: "never" } })} />
              ללא סיום
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                checked={end.type === "date"}
                onChange={() => patch({ end: { type: "date", date: end.type === "date" ? end.date : anchor } })}
              />
              עד תאריך
              <input
                type="date"
                value={end.type === "date" ? end.date : ""}
                onChange={(e) => e.target.value && patch({ end: { type: "date", date: e.target.value } })}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1"
              />
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                checked={end.type === "count"}
                onChange={() => patch({ end: { type: "count", count: end.type === "count" ? end.count : 10 } })}
              />
              אחרי
              <input
                type="number"
                min={1}
                value={end.type === "count" ? end.count : 10}
                onChange={(e) => patch({ end: { type: "count", count: Math.max(1, Number(e.target.value) || 1) } })}
                className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-center"
              />
              פעמים
            </label>
          </div>

          <div className="text-xs text-indigo-700">↻ {describeRepeat(value, anchor, today)}</div>
        </div>
      )}
    </div>
  );
}
