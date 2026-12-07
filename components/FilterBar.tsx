"use client";

import { useCallback, useMemo, useState, type ReactNode } from "react";
import {
  DATE_LABEL,
  DATE_PRESETS,
  NO_PRIORITY,
  SHOW_LABEL,
  countActive,
  describeFilters,
  emptyFilters,
  labelsOf,
  normalizeFilters,
  type DatePreset,
  type ShowFilter,
  type TaskFilters,
} from "@/lib/filters";
import { getSetting, setSetting, useAppState, usePriorities } from "@/lib/store";
import type { Space, Task } from "@/lib/types";
import { cn } from "./ui";

const SAVED_KEY = "savedFilters";

interface SavedFilter {
  id: string;
  name: string;
  filters: TaskFilters;
}

/** The filters of one screen, remembered on this device. */
export function useStoredFilters(key: string): [TaskFilters, (f: TaskFilters) => void] {
  const [filters, setFilters] = useState<TaskFilters>(() => {
    try {
      return typeof window === "undefined" ? emptyFilters() : normalizeFilters(JSON.parse(localStorage.getItem(key) ?? "null"));
    } catch {
      return emptyFilters();
    }
  });
  const set = useCallback(
    (next: TaskFilters) => {
      setFilters(next);
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        /* private mode: it just won't be remembered */
      }
    },
    [key],
  );
  return [filters, set];
}

const chip = (on: boolean) =>
  cn(
    "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition",
    on ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-600 hover:border-slate-400",
  );

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mb-3">
      <div className="mb-1.5 text-xs font-medium text-slate-500">{title}</div>
      <div className="flex flex-wrap items-center gap-1.5">{children}</div>
    </div>
  );
}

function toggle<T>(list: T[], v: T): T[] {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
}

/**
 * The filter button, search box, the chips of what is switched on, and the panel with every kind of filter.
 * `spaces` shows the "which spaces" section (the dashboard has its own space chips and leaves it out).
 * `snapshot` / `onApplySaved` let the screen add or apply things that live outside the filter (the dashboard's space selection).
 */
export function FilterBar({
  filters,
  onChange,
  tasks,
  spaces,
  snapshot,
  onApplySaved,
}: {
  filters: TaskFilters;
  onChange: (f: TaskFilters) => void;
  /** the tasks on this screen: where the label list comes from */
  tasks: Task[];
  spaces?: Space[];
  snapshot?: () => TaskFilters;
  onApplySaved?: (f: TaskFilters) => void;
}) {
  const app = useAppState();
  const order = usePriorities();
  const [open, setOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [askId, setAskId] = useState<string | null>(null); // the saved filter that "delete?" is showing for
  const saved = getSetting<SavedFilter[]>(SAVED_KEY, []);
  const labels = useMemo(() => labelsOf(tasks), [tasks]);
  const active = countActive(filters);
  const set = (patch: Partial<TaskFilters>) => onChange({ ...filters, ...patch });

  const chips = describeFilters(filters, {
    priority: (id) => order.byId.get(id)?.name ?? "עדיפות שנמחקה",
    space: (id) => app.spaces.find((s) => s.id === id)?.name ?? "מרחב",
  }).filter((c) => c.key !== "text");

  /** one tap clears every filter and the search text (the dashboard's "which spaces to show" chips are a separate choice and stay) */
  function reset() {
    onChange(emptyFilters());
    setSaveName("");
  }

  function save() {
    const name = saveName.trim().slice(0, 40);
    if (!name || active === 0) return;
    const next: SavedFilter[] = [...saved.filter((s) => s.name !== name), { id: crypto.randomUUID(), name, filters: snapshot ? snapshot() : filters }];
    setSetting(SAVED_KEY, next);
    setSaveName("");
  }

  function apply(s: SavedFilter) {
    const f = normalizeFilters(s.filters);
    if (onApplySaved) onApplySaved(f);
    else onChange({ ...f, spaces: spaces ? f.spaces : [] });
  }

  return (
    <div className="mb-4 max-w-3xl">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-medium transition",
            open || active ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-700",
          )}
        >
          <span aria-hidden>⚙︎</span> סינון
          {active > 0 && <span className="rounded-full bg-white/25 px-1.5 text-xs">{active}</span>}
        </button>
        <input
          type="search"
          value={filters.text}
          onChange={(e) => set({ text: e.target.value })}
          // always right-to-left: with "auto" an empty field counts as left-to-right in Safari, so the hint sat on the left
          dir="rtl"
          placeholder="חיפוש במשימות…"
          className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-[0.9375rem] outline-none focus:border-slate-500"
        />
      </div>

      {active > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={reset}
            className="inline-flex items-center gap-1.5 rounded-full bg-red-600 px-3.5 py-1.5 text-sm font-semibold text-white shadow-sm hover:bg-red-700"
          >
            <span aria-hidden>↺</span> איפוס הסינון
          </button>
          {chips.map((c) => (
            <span key={c.key} className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 py-1 pe-1.5 ps-3 text-sm text-slate-700">
              {c.label}
              <button type="button" onClick={() => onChange(c.clear(filters))} aria-label={`הסר: ${c.label}`} className="rounded-full px-1 text-slate-400 hover:text-slate-700">
                ✕
              </button>
            </span>
          ))}
        </div>
      )}

      {open && (
        <div className="mt-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <Section title="עדיפות (אפשר לבחור כמה)">
            {order.defs.map((d) => (
              <button
                key={d.id}
                type="button"
                aria-pressed={filters.priorities.includes(d.id)}
                onClick={() => set({ priorities: toggle(filters.priorities, d.id) })}
                className={chip(filters.priorities.includes(d.id))}
              >
                <span className="h-3 w-3 rounded-full" style={{ background: d.color }} />
                {d.name}
              </button>
            ))}
            <button
              type="button"
              aria-pressed={filters.priorities.includes(NO_PRIORITY)}
              onClick={() => set({ priorities: toggle(filters.priorities, NO_PRIORITY) })}
              className={chip(filters.priorities.includes(NO_PRIORITY))}
            >
              בלי עדיפות
            </button>
            {filters.priorities.length > 1 && (
              <span className="ms-2 inline-flex rounded-lg border border-slate-200 p-0.5 text-xs" role="group" aria-label="איך לשלב">
                {(["any", "all"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={filters.priorityMode === m}
                    onClick={() => set({ priorityMode: m })}
                    className={cn("rounded-md px-2.5 py-1 font-medium", filters.priorityMode === m ? "bg-slate-900 text-white" : "text-slate-500")}
                  >
                    {m === "any" ? "אחת מהן" : "כולן יחד"}
                  </button>
                ))}
              </span>
            )}
          </Section>

          {spaces && (
            <Section title="מרחבים">
              {spaces.map((s) => {
                const on = filters.spaces.includes(s.id);
                return (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => set({ spaces: toggle(filters.spaces, s.id) })}
                    className={chip(on)}
                  >
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
                    {s.name}
                  </button>
                );
              })}
            </Section>
          )}

          <Section title="תאריך יעד (אפשר לבחור כמה)">
            {DATE_PRESETS.map((p: DatePreset) => (
              <button
                key={p}
                type="button"
                aria-pressed={filters.dates.includes(p)}
                onClick={() => set({ dates: toggle(filters.dates, p) })}
                className={chip(filters.dates.includes(p))}
              >
                {DATE_LABEL[p]}
              </button>
            ))}
            <span className="flex max-w-full flex-wrap items-center gap-1.5 text-sm text-slate-500">
              או טווח:
              <input
                type="date"
                aria-label="מתאריך"
                value={filters.from ?? ""}
                onChange={(e) => set({ from: e.target.value || null })}
                className="min-w-0 rounded-lg border border-slate-300 px-2 py-1 text-sm"
              />
              עד
              <input
                type="date"
                aria-label="עד תאריך"
                value={filters.to ?? ""}
                onChange={(e) => set({ to: e.target.value || null })}
                className="min-w-0 rounded-lg border border-slate-300 px-2 py-1 text-sm"
              />
            </span>
          </Section>

          <Section title="ביצוע">
            {(Object.keys(SHOW_LABEL) as ShowFilter[]).map((s) => (
              <button key={s} type="button" aria-pressed={filters.show === s} onClick={() => set({ show: s })} className={chip(filters.show === s)}>
                {SHOW_LABEL[s]}
              </button>
            ))}
          </Section>

          <Section title="עוד">
            {(["any", "yes", "no"] as const).map((r) => (
              <button key={r} type="button" aria-pressed={filters.repeat === r} onClick={() => set({ repeat: r })} className={chip(filters.repeat === r)}>
                {r === "any" ? "חוזרות ולא" : r === "yes" ? "רק חוזרות" : "רק לא חוזרות"}
              </button>
            ))}
            <button type="button" aria-pressed={filters.hasNote} onClick={() => set({ hasNote: !filters.hasNote })} className={chip(filters.hasNote)}>
              עם הערה
            </button>
            <button type="button" aria-pressed={filters.hasPhotos} onClick={() => set({ hasPhotos: !filters.hasPhotos })} className={chip(filters.hasPhotos)}>
              עם תמונה
            </button>
          </Section>

          {labels.length > 0 && (
            <Section title="תגיות">
              {labels.slice(0, 40).map((l) => (
                <button key={l} type="button" aria-pressed={filters.labels.includes(l)} onClick={() => set({ labels: toggle(filters.labels, l) })} className={chip(filters.labels.includes(l))}>
                  #{l}
                </button>
              ))}
            </Section>
          )}

          <div className="border-t border-slate-100 pt-3">
            <div className="mb-1.5 text-xs font-medium text-slate-500">סינונים שמורים</div>
            {saved.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {saved.map((s) =>
                  askId === s.id ? (
                    <span key={s.id} className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 py-1 pe-1 ps-3 text-sm text-red-900">
                      <span>למחוק את ”{s.name}“?</span>
                      <button
                        type="button"
                        onClick={() => {
                          setSetting(SAVED_KEY, saved.filter((x) => x.id !== s.id));
                          setAskId(null);
                        }}
                        className="rounded-full bg-red-600 px-3 py-0.5 font-medium text-white"
                      >
                        כן, מחק
                      </button>
                      <button type="button" onClick={() => setAskId(null)} className="rounded-full border border-slate-300 bg-white px-3 py-0.5 text-slate-700">
                        לא
                      </button>
                    </span>
                  ) : (
                    <span key={s.id} className="inline-flex items-center rounded-full border border-indigo-200 bg-indigo-50 text-sm text-indigo-800">
                      <button type="button" onClick={() => apply(s)} className="py-1 pe-1 ps-3 font-medium">
                        {s.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => setAskId(s.id)}
                        aria-label={`מחק את הסינון ${s.name}`}
                        className="rounded-full px-2 py-1 text-indigo-400 hover:text-indigo-800"
                      >
                        ✕
                      </button>
                    </span>
                  ),
                )}
              </div>
            )}
            <div className="flex items-center gap-2">
              <input
                value={saveName}
                onChange={(e) => setSaveName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && save()}
                dir="rtl"
                placeholder={active ? "שם לסינון הנוכחי" : "בחר סינון כדי לשמור אותו"}
                disabled={active === 0}
                className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm outline-none focus:border-slate-500 disabled:bg-slate-50"
              />
              <button
                type="button"
                onClick={save}
                disabled={active === 0 || !saveName.trim()}
                className="shrink-0 rounded-lg bg-slate-900 px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-40"
              >
                שמור
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
