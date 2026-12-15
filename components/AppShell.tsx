"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { parseHash, useHash, useToday } from "@/lib/hooks";
import { useInboxToasts } from "@/lib/inbox-client";
import { reduceMotion } from "@/lib/motion";
import { recolorUpdates } from "@/lib/spaces";
import { initStore, migrateLegacyNotes, needsPullForRollover, rollOverdue, syncNow, updateSpace, useAppState } from "@/lib/store";
import { processVoiceQueue } from "@/lib/voice";
import { AgentChat } from "./AgentChat";
import { Dashboard } from "./Dashboard";
import { InboxSheet } from "./InboxSheet";
import { Chips, Sidebar } from "./Nav";
import { PrioritySheet } from "./PrioritySheet";
import { SpaceSheet } from "./SpaceSheet";
import { SpaceView } from "./SpaceView";
import { SyncBadge } from "./SyncBadge";
import { ThoughtsView } from "./ThoughtsView";
import { TaskSheet } from "./TaskSheet";
import { AgentLogo } from "./AgentLogo";
import { AGENT_NAME } from "@/lib/agentName";
import { UIContext, cn, type EditorTarget, type ToastItem, type UIApi } from "./ui";

const PIN_KEY = "sidebar-pinned";

/** The pushpin: filled = the side panel is pinned open, outline = it is hidden and this is the tab to bring it back. */
function PinIcon({ pinned }: { pinned: boolean }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill={pinned ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={pinned ? "" : "-rotate-45"}
      aria-hidden
    >
      <path d="M12 17v5" />
      <path d="M9 3h6l-1 6 3 3v2H7v-2l3-3z" />
    </svg>
  );
}

export function AppShell() {
  const app = useAppState();
  const [pinned, setPinned] = useState(() => {
    try {
      return typeof window === "undefined" || localStorage.getItem(PIN_KEY) !== "0";
    } catch {
      return true;
    }
  });
  const route = parseHash(useHash());
  const today = useToday();
  const [editor, setEditor] = useState<EditorTarget | null>(null);
  const [agentOpen, setAgentOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextToast = useRef(1);

  useEffect(() => {
    void initStore().then(() => void processVoiceQueue());
    const onOnline = () => void processVoiceQueue();
    window.addEventListener("online", onOnline);
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").catch((e) => console.warn("sw registration failed", e));
    }
    return () => window.removeEventListener("online", onOnline);
  }, []);

  const toast = useCallback<UIApi["toast"]>((text, action) => {
    const id = nextToast.current++;
    const life = action ? 6000 : 3500;
    setToasts((t) => [...t.slice(-2), { id, text, actionLabel: action?.label, onAction: action?.run }]);
    // it plays its exit for the last 200 ms, then goes
    setTimeout(() => setToasts((t) => t.map((x) => (x.id === id ? { ...x, leaving: true } : x))), life - 200);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), life);
  }, []);

  // A sheet that closes plays its exit first (`closing`), then is removed. Opening another one in that moment cancels the removal.
  const [closing, setClosing] = useState(false);
  const closeTimer = useRef<number | null>(null);
  const openEditor = useCallback((target: EditorTarget) => {
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
    setClosing(false);
    setEditor(target);
  }, []);
  const closeEditor = useCallback(() => {
    if (closeTimer.current !== null) return; // already on its way out
    if (reduceMotion()) {
      setEditor(null);
      return;
    }
    setClosing(true);
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = null;
      setEditor(null);
      setClosing(false);
    }, 180);
  }, []);

  const api = useMemo<UIApi>(
    () => ({
      today,
      toast,
      openEditor,
      closeEditor,
      closing,
      openAgent: () => setAgentOpen(true),
    }),
    [today, toast, openEditor, closeEditor, closing],
  );

  // The app opens from the copy saved on the device and fetches the newest one behind it (see public/sw.js): say when one arrived
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === "new-version") toast("יש גרסה חדשה של האפליקציה", { label: "רענן", run: () => window.location.reload() });
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, [toast]);

  // The spaces that still wear the first palette's colours are painted with the current palette's (matched by colour, see `recolorUpdates`).
  // Every device does it and it settles by itself: a repainted space no longer matches, so nothing loops and a hand-picked colour stays.
  useEffect(() => {
    if (!app.ready) return;
    for (const u of recolorUpdates(app.spaces)) updateSpace(u.id, { color: u.color });
  }, [app.ready, app.spaces]);

  // The old single notes (of each space, and of the dashboard) become the first note of that space, once the first sync has told what exists
  useEffect(() => {
    if (app.ready && app.sync.lastSync) migrateLegacyNotes(); // `lastSync` changes when a pull finishes
  }, [app.ready, app.sync.lastSync]);

  // A task that was not done on its day moves to today, on every device (after the first pull of the session, and again when the day turns)
  useEffect(() => {
    if (!app.ready || !app.sync.lastSync) return;
    if (needsPullForRollover(today)) {
      void syncNow(); // the day turned: learn what other devices did first, then this effect runs again (lastSync changes)
      return;
    }
    const before = rollOverdue(today);
    if (!before.length) return;
    toast(before.length === 1 ? "משימה שלא בוצעה הועברה להיום" : `${before.length} משימות שלא בוצעו הועברו להיום`);
  }, [app.ready, app.sync.lastSync, today, toast]);

  // Botti wrote something while the app is open
  useInboxToasts(app.ready, (count, last) => {
    const text = count > 1 ? `בוטי שלח ${count} הודעות` : last.added.length ? `בוטי הוסיף: ${last.added[0]}` : "בוטי שלח הודעה";
    toast(text, { label: "פתח", run: () => setEditor({ kind: "inbox" }) });
  });

  function setPin(next: boolean) {
    setPinned(next);
    try {
      localStorage.setItem(PIN_KEY, next ? "1" : "0");
    } catch {
      /* private mode: the choice just doesn't stick */
    }
  }

  const title =
    route.name === "space" ? (app.spaces.find((s) => s.id === route.id && !s.deleted)?.name ?? "מרחב") : route.name === "thoughts" ? "הגיגים" : "דשבורד";

  if (!app.ready) {
    return <div className="flex min-h-dvh items-center justify-center text-slate-400">טוען…</div>;
  }

  const spacesCount = app.spaces.filter((s) => !s.deleted).length;
  if (!app.sync.firstSyncDone && spacesCount === 0) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 p-8 text-center">
        <div className="text-5xl">✓</div>
        <h1 className="text-xl font-bold">המשימות שלי</h1>
        <p className="max-w-sm text-slate-600">
          בפעם הראשונה במכשיר הזה צריך חיבור לאינטרנט כדי להוריד את המשימות. אחר כך הכול עובד גם בלי רשת.
        </p>
        <SyncBadge />
        <button type="button" onClick={() => void syncNow()} className="rounded-xl bg-slate-900 px-6 py-3 font-semibold text-white">
          נסה שוב
        </button>
      </div>
    );
  }

  return (
    <UIContext.Provider value={api}>
      <div className="min-h-dvh md:flex">
        {pinned ? (
          <aside className="hidden md:sticky md:top-0 md:flex md:h-dvh md:w-64 md:shrink-0 md:flex-col md:border-e md:border-slate-200 md:bg-white md:p-4">
            <div className="mb-2 flex items-center gap-2 px-2 text-lg font-bold text-slate-900">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-600 to-teal-600 text-white">✓</span>
              <span className="flex-1">המשימות שלי</span>
              <button
                type="button"
                onClick={() => setPin(false)}
                aria-pressed
                aria-label="הסתר את הצד (משחרר את הסיכה)"
                title="נעוץ: הצד תמיד פתוח. לחיצה מסתירה אותו וחוסכת מקום"
                className="rounded-lg p-1.5 text-slate-700 hover:bg-slate-100"
              >
                <PinIcon pinned />
              </button>
            </div>
            <SyncBadge className="mb-3 self-start" />
            <div className="min-h-0 flex-1 overflow-y-auto pb-20">
              <Sidebar route={route} />
            </div>
          </aside>
        ) : (
          <button
            type="button"
            onClick={() => setPin(true)}
            aria-label="פתח את הצד ונעץ אותו"
            title="הצד מוסתר. לחיצה פותחת אותו ונועצת"
            className="hidden text-slate-400 hover:bg-slate-100 hover:text-slate-700 md:sticky md:top-0 md:flex md:h-dvh md:w-9 md:shrink-0 md:items-start md:justify-center md:border-e md:border-slate-200 md:bg-white md:pt-4"
          >
            <PinIcon pinned={false} />
          </button>
        )}

        <div className="min-w-0 flex-1">
          <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 pt-[env(safe-area-inset-top)] backdrop-blur md:hidden">
            <div className="flex items-center justify-between gap-2 px-4 py-2.5">
              <div className="flex min-w-0 items-center gap-2 font-bold text-slate-900">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-600 to-teal-600 text-sm text-white">✓</span>
                <span className="truncate">{title}</span>
              </div>
              <SyncBadge className="max-w-[60%]" />
            </div>
            <Chips route={route} />
          </header>

          <main className="px-4 py-5 pb-32 md:px-8 md:py-8">
            {/* a new page rises into place when you go to another space or back to the dashboard */}
            <div key={route.name === "space" ? `space:${route.id}` : route.name} className="fx-page-in">
              {route.name === "space" ? <SpaceView key={route.id} spaceId={route.id} /> : route.name === "thoughts" ? <ThoughtsView /> : <Dashboard />}
            </div>
          </main>
        </div>
      </div>

      {!agentOpen && (
        <button
          type="button"
          onClick={() => setAgentOpen(true)}
          aria-label={`דבר עם ${AGENT_NAME}`}
          className="fx-fab fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] right-4 z-40 flex h-14 items-center gap-2 rounded-full bg-gradient-to-br from-indigo-600 to-violet-600 px-5 text-white shadow-xl"
        >
          <AgentLogo size={30} />
          <span className="text-sm font-semibold">{AGENT_NAME}</span>
        </button>
      )}
      <AgentChat open={agentOpen} onClose={() => setAgentOpen(false)} />

      {editor && (editor.kind === "task-new" || editor.kind === "task-edit") && (
        <TaskSheet key={editor.kind === "task-edit" ? editor.id : "new"} target={editor} />
      )}
      {editor && (editor.kind === "space-new" || editor.kind === "space-edit") && (
        <SpaceSheet key={editor.kind === "space-edit" ? editor.id : "new"} target={editor} />
      )}
      {editor?.kind === "priorities" && <PrioritySheet onClose={closeEditor} />}
      {editor?.kind === "inbox" && <InboxSheet onClose={closeEditor} />}

      <div className="pointer-events-none fixed inset-x-0 bottom-24 z-[80] flex flex-col items-center gap-2 px-4 md:bottom-6">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={cn(
              "pointer-events-auto flex items-center gap-3 rounded-xl bg-slate-900 px-4 py-2.5 text-sm text-white shadow-xl",
              t.leaving ? "fx-toast-out" : "fx-toast-in",
            )}
          >
            <span>{t.text}</span>
            {t.onAction && (
              <button
                type="button"
                onClick={() => {
                  t.onAction?.();
                  setToasts((x) => x.filter((y) => y.id !== t.id));
                }}
                className="font-semibold text-amber-300"
              >
                {t.actionLabel}
              </button>
            )}
          </div>
        ))}
      </div>
    </UIContext.Provider>
  );
}
