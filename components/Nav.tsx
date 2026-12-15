"use client";

import { go, type Route } from "@/lib/hooks";
import { useInbox } from "@/lib/inbox-client";
import { activeSpaces, useAppState } from "@/lib/store";
import { SortableSpaces } from "./SortableSpaces";
import { cn, useUI } from "./ui";
import { ThoughtsMini } from "./ThoughtsView";

/** The little red count on the Botti buttons: new messages from Botti, or requests waiting for approval. */
function Badge({ n, className }: { n: number; className?: string }) {
  if (n <= 0) return null;
  return (
    <span className={cn("inline-flex min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 text-xs font-bold leading-5 text-white", className)}>
      {n > 9 ? "9+" : n}
    </span>
  );
}

export function Sidebar({ route }: { route: Route }) {
  const app = useAppState();
  const { openEditor } = useUI();
  const { attention } = useInbox();
  const spaces = activeSpaces(app);
  const openCount = (id: string) => app.tasks.filter((t) => t.space_id === id && !t.deleted && !t.done).length;

  const item = (active: boolean) =>
    cn(
      "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start text-[0.9375rem] transition",
      // the page you are on: a soft indigo, not black
      active ? "bg-indigo-100 font-semibold text-indigo-900" : "text-slate-700 hover:bg-slate-100",
    );

  return (
    <nav className="space-y-1">
      <button type="button" className={item(route.name === "dashboard")} onClick={() => go({ name: "dashboard" })}>
        <span>🏠</span>
        <span className="flex-1">דשבורד</span>
      </button>
      <button type="button" className={item(false)} onClick={() => openEditor({ kind: "inbox" })}>
        <span>🤖</span>
        <span className="flex-1">בוטי</span>
        <Badge n={attention} />
      </button>
      <div className="px-3 pb-1 pt-4 text-xs font-medium text-slate-400">מרחבים</div>
      <div className="space-y-1">
        <SortableSpaces spaces={spaces} direction="vertical">
          {(s) => {
            const active = route.name === "space" && route.id === s.id;
            return (
              <button type="button" className={item(active)} onClick={() => go({ name: "space", id: s.id })}>
                <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: s.color }} />
                <span className="flex-1 truncate">{s.name}</span>
                <span className={cn("text-xs", active ? "text-indigo-700/70" : "text-slate-400")}>{openCount(s.id)}</span>
              </button>
            );
          }}
        </SortableSpaces>
      </div>
      <button
        type="button"
        onClick={() => openEditor({ kind: "space-new" })}
        className="mt-2 flex w-full items-center gap-3 rounded-xl border border-dashed border-slate-300 px-3 py-2.5 text-start text-sm text-slate-500 hover:bg-slate-50"
      >
        <span>＋</span> מרחב חדש
      </button>
      <button
        type="button"
        onClick={() => openEditor({ kind: "priorities" })}
        className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start text-sm text-slate-500 hover:bg-slate-100"
      >
        <span>🚦</span> ניהול עדיפויות
      </button>
      <button type="button" className={item(route.name === "thoughts")} onClick={() => go({ name: "thoughts" })}>
        <span>💭</span>
        <span className="flex-1">הגיגים ומחשבות</span>
      </button>
      {route.name !== "thoughts" && <ThoughtsMini />}
    </nav>
  );
}

/** Horizontal chips for phones. */
export function Chips({ route }: { route: Route }) {
  const app = useAppState();
  const { openEditor } = useUI();
  const { attention } = useInbox();
  const spaces = activeSpaces(app);
  const chip = (active: boolean) =>
    cn(
      "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm transition",
      active ? "border-indigo-300 bg-indigo-100 font-medium text-indigo-900" : "border-slate-300 bg-white text-slate-700",
    );
  return (
    <div className="flex gap-2 overflow-x-auto px-4 pb-3 [scrollbar-width:none]">
      <button type="button" className={chip(route.name === "dashboard")} onClick={() => go({ name: "dashboard" })}>
        🏠 דשבורד
      </button>
      <button type="button" className={chip(false)} onClick={() => openEditor({ kind: "inbox" })}>
        🤖 בוטי
        <Badge n={attention} className="-me-1" />
      </button>
      <SortableSpaces spaces={spaces} direction="horizontal" itemClassName="shrink-0">
        {(s) => (
          <button
            type="button"
            className={chip(route.name === "space" && route.id === s.id)}
            onClick={() => go({ name: "space", id: s.id })}
          >
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
            {s.name}
          </button>
        )}
      </SortableSpaces>
      <button type="button" className={chip(route.name === "thoughts")} onClick={() => go({ name: "thoughts" })}>
        💭 הגיגים
      </button>
      <button type="button" className={chip(false)} onClick={() => openEditor({ kind: "space-new" })} aria-label="מרחב חדש">
        ＋
      </button>
    </div>
  );
}
