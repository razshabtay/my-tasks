"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  isStale,
  loadChats,
  loadRemoved,
  mergeChats,
  mergeRemovals,
  removeChat,
  sanitizeChat,
  sanitizeRemovals,
  saveChats,
  saveRemoved,
  settleCards,
  titleOf,
  upsertChat,
  whenLabel,
  type Chat,
  type ChatMessage,
  type Removal,
} from "@/lib/agent-chats";
import { useOnline } from "@/lib/hooks";
import { activeSpaces, syncNow, useAppState } from "@/lib/store";
import { VoiceButton } from "./VoiceButton";
import { PendingCardView, decideCard, readPin, savePin, type PendingCard } from "./pending";
import { cn, useUI } from "./ui";
import { AgentLogo } from "./AgentLogo";
import { AGENT_NAME } from "@/lib/agentName";

type Msg = ChatMessage;

interface AgentStatus {
  pinSet: boolean;
  grok: boolean;
  /** Botti can send tasks and requests back to the app */
  grokInbound: boolean;
  gmail: { configured: boolean; connected: boolean };
  agent: boolean;
}

const SUGGESTIONS = ["מה המשימות הכי חשובות?", "מה יש לי היום?", "מה יש לי השבוע?"];

/** The model sometimes slips in Markdown; the chat shows plain text. */
function plain(s: string): string {
  return s.replace(/\*\*(.+?)\*\*/g, "$1").replace(/^#{1,6}\s+/gm, "").replace(/^\s*[*]\s+/gm, "- ");
}

const noop = () => {};

/** Stores conversations (and deletions) in the cloud so every device shows them. True when the cloud took them. */
async function postChats(chats: Chat[], removed: Removal[]): Promise<boolean> {
  try {
    const res = await fetch("/api/agent/chats", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chats, removed }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** The conversation bubbles (and the approval cards inside them). */
function Bubbles({
  messages,
  hasPin,
  onDecide,
}: {
  messages: Msg[];
  hasPin: boolean;
  onDecide?: (msgId: number, card: PendingCard, approve: boolean, pin?: string) => void;
}) {
  return (
    <>
      {messages.map((m, i) => (
        <div key={m.id} className={cn("flex flex-col gap-2", m.role === "user" ? "items-start" : "items-end")}>
          {m.text && (
            <div
              className={cn(
                "max-w-[88%] whitespace-pre-wrap rounded-2xl px-3.5 py-2 text-[0.9375rem] leading-relaxed",
                // the newest bubble pops in from its own side
                i === messages.length - 1 && (m.role === "user" ? "fx-bubble-user" : "fx-bubble-bot"),
                m.role === "user"
                  ? "rounded-es-sm bg-indigo-600 text-white"
                  : m.kind === "error"
                    ? "rounded-ee-sm bg-red-50 text-red-800"
                    : "rounded-ee-sm bg-slate-100 text-slate-900",
              )}
            >
              {m.text}
            </div>
          )}
          {m.cards?.map((c) => (
            <PendingCardView
              key={c.id}
              card={c}
              storedPin={hasPin}
              onApprove={(pin) => (onDecide ?? noop)(m.id, c, true, pin)}
              onReject={() => (onDecide ?? noop)(m.id, c, false)}
            />
          ))}
        </div>
      ))}
    </>
  );
}

/** The current time, read only from event handlers (never while rendering). */
const nowMs = () => Date.now();

const SWIPE_REVEAL = 96;

/**
 * A list row that can be swiped sideways (either direction) to show a red delete button; a long swipe does the same as tapping it.
 * Neither deletes by itself: both ask "are you sure?" in the row first, and only the red "yes" calls `onDelete`.
 * Works with a finger and with a mouse. Vertical movement still scrolls the list.
 */
function SwipeToDelete({ onDelete, question, children }: { onDelete: () => void; question: string; children: React.ReactNode }) {
  const [asking, setAsking] = useState(false);
  const [dx, setDx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const live = useRef(0);
  const gesture = useRef<{ x: number; y: number; base: number; horizontal: boolean | null } | null>(null);
  const moved = useRef(false);

  function move(to: number) {
    live.current = to;
    setDx(to);
  }

  function ask() {
    move(0);
    setAsking(true);
  }

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    gesture.current = { x: e.clientX, y: e.clientY, base: live.current, horizontal: null };
    moved.current = false;
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const g = gesture.current;
    if (!g) return;
    const mx = e.clientX - g.x;
    const my = e.clientY - g.y;
    if (g.horizontal === null) {
      if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
      g.horizontal = Math.abs(mx) > Math.abs(my);
      if (g.horizontal) {
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* the pointer is already gone; the swipe still follows the events it gets */
        }
        setDragging(true);
      }
    }
    if (!g.horizontal) return;
    moved.current = true;
    move(Math.max(-SWIPE_REVEAL * 1.6, Math.min(SWIPE_REVEAL * 1.6, g.base + mx)));
  }

  function onPointerEnd() {
    const g = gesture.current;
    gesture.current = null;
    if (!g?.horizontal) return;
    setDragging(false);
    const at = Math.abs(live.current);
    if (at >= SWIPE_REVEAL * 1.4) ask();
    else move(at > SWIPE_REVEAL / 2 ? Math.sign(live.current) * SWIPE_REVEAL : 0);
  }

  if (asking) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3">
        <span className="font-medium text-red-900">{question}</span>
        <span className="flex shrink-0 items-center gap-2 text-sm">
          <button type="button" onClick={onDelete} className="rounded-lg bg-red-600 px-3 py-1.5 font-medium text-white">
            כן, מחק
          </button>
          <button type="button" onClick={() => setAsking(false)} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-slate-700">
            לא
          </button>
        </span>
      </div>
    );
  }

  return (
    <div className={cn("relative select-none overflow-hidden rounded-xl", dx !== 0 && "bg-red-600")}>
      {/* the red field under the row: the word sits on whichever side the row was pushed away from (physical left/right, so it
          is the same in a right-to-left page) */}
      {dx > 0 && (
        <button
          type="button"
          onClick={ask}
          style={{ width: dx }}
          className="absolute inset-y-0 left-0 flex items-center justify-center overflow-hidden whitespace-nowrap text-base font-bold text-white"
        >
          מחק
        </button>
      )}
      {dx < 0 && (
        <button
          type="button"
          onClick={ask}
          style={{ width: -dx }}
          className="absolute inset-y-0 right-0 flex items-center justify-center overflow-hidden whitespace-nowrap text-base font-bold text-white"
        >
          מחק
        </button>
      )}
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onClickCapture={(e) => {
          // a swipe is not a tap, and tapping an opened row just closes it
          if (moved.current || live.current !== 0) {
            e.preventDefault();
            e.stopPropagation();
            if (!moved.current) move(0);
            moved.current = false;
          }
        }}
        style={{ transform: `translateX(${dx}px)`, transition: dragging ? "none" : "transform 180ms ease-out", touchAction: "pan-y" }}
        className="bg-white"
      >
        {children}
      </div>
    </div>
  );
}

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        "flex-1 rounded-lg px-3 py-2 text-sm font-semibold transition",
        active ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700",
      )}
    >
      {children}
    </button>
  );
}

export function AgentChat({ open, onClose }: { open: boolean; onClose: () => void }) {
  const app = useAppState();
  const online = useOnline();
  const { today, toast } = useUI();
  const spaces = useMemo(() => activeSpaces(app), [app]);

  // AgentChat is only ever rendered on the client (AppShell waits for the local store), so reading localStorage here is safe.
  // The conversation that was open last stays open for a while; after a long pause the agent opens clean.
  const [initial] = useState(() => {
    const all = loadChats();
    const resume = all[0] && !isStale(all[0]) ? all[0] : null;
    return { resume, rest: resume ? all.slice(1) : all, now: Date.now(), removed: loadRemoved() };
  });
  // conversations deleted on this device (sent to the cloud so other devices drop them too), and what the cloud already has
  const removed = useRef<Removal[]>(initial.removed);
  const pushed = useRef(new Map<string, number>());
  const pushedRemovals = useRef(new Set<string>());
  const lastPull = useRef(0);
  /** the conversations other than the one on screen */
  const [archive, setArchive] = useState<Chat[]>(initial.rest);
  const [current, setCurrent] = useState<{ id: string; started: number }>(() =>
    initial.resume ? { id: initial.resume.id, started: initial.resume.started } : { id: crypto.randomUUID(), started: Date.now() },
  );
  const [messages, setMessages] = useState<Msg[]>(initial.resume?.messages ?? []);
  const lastActivity = useRef(initial.resume?.updated ?? initial.now);
  const [tab, setTab] = useState<"now" | "history">("now");
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [scopePanel, setScopePanel] = useState(false);
  const [connPanel, setConnPanel] = useState(false);
  const [status, setStatus] = useState<AgentStatus | null>(null);
  const [pinDraft, setPinDraft] = useState("");
  const [hasPin, setHasPin] = useState(() => readPin() !== "");
  const nextId = useRef(messages.reduce((mx, m) => Math.max(mx, m.id), 0) + 1);
  const scroller = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // The agent works on every space unless you narrow it down here, and a new conversation starts with all of them again.
  const [override, setOverride] = useState<string[] | null>(null);
  const spaceIds = spaces.map((s) => s.id);
  const scopeIds = (override ?? spaceIds).filter((id) => spaceIds.includes(id));
  const allSelected = scopeIds.length === spaceIds.length;
  const scopeLabel = allSelected
    ? "כל המרחבים"
    : scopeIds.length <= 2
      ? scopeIds.map((id) => spaces.find((s) => s.id === id)?.name ?? "").join(", ")
      : `${scopeIds.length} מרחבים`;

  function toggleSpace(id: string) {
    const cur = new Set(scopeIds);
    if (cur.has(id)) {
      if (cur.size === 1) return; // always at least one
      cur.delete(id);
    } else cur.add(id);
    setOverride(spaceIds.filter((x) => cur.has(x)));
  }

  function snapshot(): Chat {
    return { id: current.id, started: current.started, updated: lastActivity.current, messages };
  }

  // remember the conversation as it grows: on this device right away, and in the cloud a moment later
  useEffect(() => {
    if (messages.length) lastActivity.current = Date.now();
  }, [messages]);
  useEffect(() => {
    saveChats(messages.length ? upsertChat(archive, { id: current.id, started: current.started, updated: lastActivity.current, messages }) : archive);
  }, [messages, current, archive]);

  useEffect(() => {
    if (!online) return;
    const all: Chat[] = [...(messages.length ? [{ id: current.id, started: current.started, updated: lastActivity.current, messages }] : []), ...archive];
    const dirty = all.filter((c) => (pushed.current.get(c.id) ?? -1) < c.updated);
    const gone = removed.current.filter((r) => !pushedRemovals.current.has(r.id));
    if (!dirty.length && !gone.length) return;
    const timer = setTimeout(async () => {
      // a few conversations per request keeps each one small
      for (let i = 0; i === 0 || i < dirty.length; i += 8) {
        const part = dirty.slice(i, i + 8);
        if (!(await postChats(part, i === 0 ? gone : []))) return;
        for (const c of part) pushed.current.set(c.id, c.updated);
        if (i === 0) for (const r of gone) pushedRemovals.current.add(r.id);
      }
    }, 1500);
    return () => clearTimeout(timer);
  }, [messages, current, archive, online]);

  // the conversations held on other devices: loaded when the agent opens, and again when the history tab is opened
  const currentId = useRef(current.id);
  useEffect(() => {
    currentId.current = current.id;
  }, [current.id]);
  const historyTab = tab === "history";
  useEffect(() => {
    if (!open || !online || Date.now() - lastPull.current < 15_000) return;
    lastPull.current = Date.now();
    // not cancelled when the effect re-runs: the answer is merged whenever it arrives
    fetch("/api/agent/chats", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ chats?: unknown; removed?: unknown }>) : null))
      .then((data) => {
        if (!data) return;
        const remote = (Array.isArray(data.chats) ? data.chats : []).map(sanitizeChat).filter((c): c is Chat => !!c);
        removed.current = mergeRemovals(removed.current, sanitizeRemovals(data.removed));
        saveRemoved(removed.current);
        for (const r of sanitizeRemovals(data.removed)) pushedRemovals.current.add(r.id);
        for (const c of remote) pushed.current.set(c.id, Math.max(pushed.current.get(c.id) ?? -1, c.updated));
        setArchive((prev) =>
          mergeChats(
            prev,
            remote.filter((c) => c.id !== currentId.current),
            removed.current,
          ).filter((c) => c.id !== currentId.current),
        );
      })
      .catch(() => {});
  }, [open, online, historyTab]);

  function startNewChat() {
    if (busy) return;
    if (messages.length) setArchive((prev) => upsertChat(prev, snapshot()));
    setCurrent({ id: crypto.randomUUID(), started: Date.now() });
    lastActivity.current = Date.now();
    setMessages([]);
    nextId.current = 1;
    setInput("");
    setOverride(null);
    setScopePanel(false);
    setTab("now");
    setViewingId(null);
  }

  function continueChat(chat: Chat) {
    if (busy) return;
    const settled = settleCards(chat);
    setArchive((prev) => removeChat(messages.length ? upsertChat(prev, snapshot()) : prev, chat.id));
    setCurrent({ id: settled.id, started: settled.started });
    lastActivity.current = Date.now();
    setMessages(settled.messages);
    nextId.current = settled.messages.reduce((mx, m) => Math.max(mx, m.id), 0) + 1;
    setOverride(null);
    setTab("now");
    setViewingId(null);
  }

  function deleteChat(id: string, withUndo = false) {
    const chat = archive.find((c) => c.id === id);
    removed.current = mergeRemovals(removed.current, [{ id, at: nowMs() }]);
    saveRemoved(removed.current);
    setArchive((prev) => removeChat(prev, id));
    setConfirmDeleteId(null);
    setViewingId(null);
    // a swipe asks "are you sure" first; on top of that it can be taken back; the restored copy is newer than the deletion everywhere
    if (withUndo && chat) {
      toast("השיחה נמחקה", { label: "ביטול", run: () => setArchive((prev) => upsertChat(prev, { ...chat, updated: nowMs() })) });
    }
  }

  // opening the agent: the current conversation, or a clean one after a long pause
  const wasOpen = useRef(open);
  useEffect(() => {
    if (open && !wasOpen.current) {
      setTab("now");
      setViewingId(null);
      setConfirmDeleteId(null);
      // a reaction to the agent being opened, not something that can be worked out while rendering
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (messages.length && isStale(snapshot()) && !busy) startNewChat();
    }
    wasOpen.current = open;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // status of the external abilities, loaded when the chat opens
  useEffect(() => {
    if (!open || !online) return;
    let alive = true;
    fetch("/api/agent/status")
      .then((r) => (r.ok ? (r.json() as Promise<AgentStatus>) : null))
      .then((s) => alive && s && setStatus(s))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [open, online]);

  // returning from Google's consent screen
  useEffect(() => {
    const url = new URL(window.location.href);
    const g = url.searchParams.get("google");
    if (!g) return;
    toast(g === "connected" ? "Gmail חובר בהצלחה ✓" : "החיבור ל-Gmail נכשל. נסה שוב.");
    url.searchParams.delete("google");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  }, [toast]);

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = viewingId || tab === "history" ? 0 : el.scrollHeight;
  }, [messages, busy, open, tab, viewingId]);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [input, open, tab]);

  function addMsg(m: Omit<Msg, "id">): number {
    const id = nextId.current++;
    setMessages((cur) => [...cur.slice(-60), { ...m, id }]);
    return id;
  }

  async function send(text: string) {
    const clean = text.trim();
    if (!clean || busy) return;
    if (!navigator.onLine) {
      toast(`${AGENT_NAME} עובד רק עם חיבור לאינטרנט.`);
      return;
    }
    const history = messages.filter((m) => m.kind !== "error").map((m) => ({ role: m.role, content: m.text }));
    addMsg({ role: "user", text: clean });
    setInput("");
    setBusy(true);
    try {
      // the agent reads the cloud copy, so push everything that is still waiting on this device first
      await syncNow();
      const res = await fetch("/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: [...history, { role: "user", content: clean }],
          scope: scopeIds,
          today,
          tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        reply?: string;
        pending?: Omit<PendingCard, "state">[];
        changed?: boolean;
        error?: string;
      };
      if (!res.ok) {
        addMsg({ role: "assistant", text: data.error ?? "משהו השתבש. נסה שוב.", kind: "error" });
        return;
      }
      addMsg({
        role: "assistant",
        text: plain(data.reply ?? ""),
        cards: data.pending?.map((p) => ({ ...p, state: "idle" as const })),
      });
      if (data.changed) await syncNow();
    } catch {
      addMsg({ role: "assistant", text: "אין תקשורת עם השרת. בדוק את החיבור ונסה שוב.", kind: "error" });
    } finally {
      setBusy(false);
    }
  }

  function patchCard(msgId: number, cardId: string, patch: Partial<PendingCard>) {
    setMessages((cur) =>
      cur.map((m) => (m.id === msgId ? { ...m, cards: m.cards?.map((c) => (c.id === cardId ? { ...c, ...patch } : c)) } : m)),
    );
  }

  async function decide(msgId: number, card: PendingCard, approve: boolean, pin?: string) {
    if (card.state === "busy") return;
    patchCard(msgId, card.id, { state: "busy", error: undefined });
    const out = await decideCard(card, approve, pin);
    if (!out.ok) {
      if (out.needPin) setHasPin(false);
      patchCard(msgId, card.id, { state: "idle", needPin: out.needPin || card.needPin, error: out.error });
      return;
    }
    if (approve && card.requiresPin && pin) setHasPin(true);
    patchCard(msgId, card.id, { state: approve ? "done" : "rejected" });
    addMsg({ role: "assistant", text: out.message });
    if (out.changed) await syncNow();
  }

  async function connectGmail() {
    const pin = pinDraft.trim() || readPin();
    if (!pin) {
      toast("הזן את ה-PIN קודם.");
      return;
    }
    try {
      const res = await fetch("/api/google/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        toast(data.error ?? "החיבור נכשל.");
        return;
      }
      savePin(pin);
      window.location.href = data.url;
    } catch {
      toast("אין תקשורת עם השרת.");
    }
  }

  const connLine = (ok: boolean | null, okText: string, offText: string) => (
    <span className={cn("font-medium", ok ? "text-emerald-700" : "text-slate-500")}>{ok === null ? "…" : ok ? okText : offText}</span>
  );

  const previous = archive.filter((c) => c.messages.length > 0);
  const viewing = viewingId ? previous.find((c) => c.id === viewingId) ?? null : null;
  const showNow = tab === "now";

  return (
    <section
      aria-label={AGENT_NAME}
      className={cn(
        "fixed inset-0 z-50 flex-col bg-white md:inset-y-0 md:left-0 md:right-auto md:w-[420px] md:border-r md:border-slate-200 md:shadow-2xl",
        open ? "fx-agent-in flex" : "hidden",
      )}
      style={{ height: "100dvh" }}
    >
      <header className="border-b border-slate-200 pt-[env(safe-area-inset-top)]">
        <div className="flex items-center justify-between gap-2 px-4 py-2.5">
          <div className="flex items-center gap-2 font-bold text-slate-900">
            <AgentLogo size={32} />
            {AGENT_NAME}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={startNewChat}
              disabled={busy || (showNow && messages.length === 0)}
              className="h-10 shrink-0 whitespace-nowrap rounded-full bg-indigo-600 px-3 text-sm font-semibold text-white hover:bg-indigo-700 disabled:bg-slate-100 disabled:text-slate-400"
            >
              ＋ שיחה חדשה
            </button>
            <button
              type="button"
              onClick={() => {
                setConnPanel((v) => !v);
                setScopePanel(false);
              }}
              aria-label="חיבורים"
              className={cn("h-10 w-10 rounded-full text-xl", connPanel ? "bg-slate-200" : "hover:bg-slate-100")}
            >
              ⚙
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="סגור"
              className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-3xl leading-none text-slate-700 hover:bg-slate-200"
            >
              ✕
            </button>
          </div>
        </div>

        <div role="tablist" className="mx-4 mb-2.5 flex gap-1 rounded-xl bg-slate-100 p-1">
          <TabButton
            active={showNow}
            onClick={() => {
              setTab("now");
              setViewingId(null);
            }}
          >
            שיחה נוכחית
          </TabButton>
          <TabButton
            active={!showNow}
            onClick={() => {
              setTab("history");
              setScopePanel(false);
            }}
          >
            שיחות קודמות{previous.length > 0 ? ` (${previous.length})` : ""}
          </TabButton>
        </div>

        {showNow && (
          <div className="px-4 pb-2.5">
            <button
              type="button"
              onClick={() => {
                setScopePanel((v) => !v);
                setConnPanel(false);
              }}
              className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-slate-300 bg-slate-50 px-3 py-1 text-sm"
            >
              <span className="text-slate-500">עובד על:</span>
              <span className="truncate font-semibold text-slate-900">{scopeLabel}</span>
              <span className="text-xs text-slate-400">{scopePanel ? "▴" : "▾"}</span>
            </button>
          </div>
        )}

        {showNow && scopePanel && (
          <div className="border-t border-slate-100 bg-slate-50 px-4 py-3">
            <div className="mb-2 flex flex-wrap gap-2">
              {spaces.map((s) => {
                const on = scopeIds.includes(s.id);
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => toggleSpace(s.id)}
                    aria-pressed={on}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm",
                      on ? "border-transparent text-white" : "border-slate-300 bg-white text-slate-600",
                    )}
                    style={on ? { backgroundColor: s.color } : undefined}
                  >
                    {on ? "✓" : ""} {s.name}
                  </button>
                );
              })}
            </div>
            <div className="flex gap-3 text-sm">
              <button type="button" className="font-semibold text-indigo-700" onClick={() => setOverride(null)}>
                כל המרחבים
              </button>
            </div>
            <p className="mt-2 text-xs text-slate-500">{AGENT_NAME} רואה ומשנה רק משימות במרחבים שמסומנים כאן. כל שיחה חדשה מתחילה עם כל המרחבים.</p>
          </div>
        )}

        {connPanel && (
          <div className="space-y-2 border-t border-slate-100 bg-slate-50 px-4 py-3 text-sm">
            <div className="flex justify-between">
              <span>{AGENT_NAME} (AI)</span>
              {connLine(status ? status.agent : null, "מוכן", "חסר מפתח בשרת")}
            </div>
            <div className="flex justify-between">
              <span>Gmail (שליחת מיילים)</span>
              {connLine(
                status ? status.gmail.connected : null,
                "מחובר",
                status?.gmail.configured ? "לא מחובר" : "עוד לא הוגדר",
              )}
            </div>
            <div className="flex justify-between">
              <span>Grok Bot</span>
              {connLine(status ? status.grok : null, "מחובר", "עוד לא הוגדר")}
            </div>
            <div className="flex justify-between">
              <span>בוטי שולח לאפליקציה</span>
              {connLine(status ? status.grokInbound : null, "פעיל", "עוד לא הוגדר")}
            </div>
            <div className="flex justify-between">
              <span>PIN לפעולות חיצוניות</span>
              {connLine(status ? status.pinSet : null, hasPin ? "הוגדר ונשמר במכשיר" : "הוגדר בשרת", "עוד לא הוגדר")}
            </div>
            {status?.gmail.configured && !status.gmail.connected && (
              <div className="flex items-center gap-2 pt-1">
                {!hasPin && (
                  <input
                    type="password"
                    inputMode="numeric"
                    autoComplete="off"
                    value={pinDraft}
                    onChange={(e) => setPinDraft(e.target.value)}
                    placeholder="PIN"
                    className="w-24 rounded-lg border border-slate-300 px-3 py-2 text-center"
                  />
                )}
                <button type="button" onClick={() => void connectGmail()} className="rounded-lg bg-slate-900 px-4 py-2 font-semibold text-white">
                  חבר את Gmail
                </button>
              </div>
            )}
            {hasPin && (
              <button
                type="button"
                className="text-xs text-slate-500 underline"
                onClick={() => {
                  savePin("");
                  setHasPin(false);
                  toast("ה-PIN נמחק מהמכשיר הזה.");
                }}
              >
                שכח את ה-PIN במכשיר הזה
              </button>
            )}
          </div>
        )}
      </header>

      <div ref={scroller} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
        {showNow && (
          <>
            {messages.length === 0 && (
              <div className="space-y-3 pt-4 text-center">
                <div className="fx-bob flex justify-center" aria-hidden>
                  <AgentLogo size={64} />
                </div>
                <p className="text-slate-600">אפשר לבקש ממני לקרוא, להוסיף, לעדכן ולמחוק משימות. גם בקול 🎤</p>
                <div className="flex flex-wrap justify-center gap-2">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      disabled={!online || busy}
                      onClick={() => void send(s)}
                      className="rounded-full border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 disabled:opacity-50"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <Bubbles messages={messages} hasPin={hasPin} onDecide={(id, card, approve, pin) => void decide(id, card, approve, pin)} />

            {busy && (
              <div className="flex justify-end">
                <div className="rounded-2xl rounded-ee-sm bg-slate-100 px-4 py-2 text-slate-500">
                  חושב
                  {[0, 1, 2].map((i) => (
                    <span key={i} className="fx-dot" style={{ animationDelay: `${i * 150}ms` }}>
                      .
                    </span>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {!showNow && !viewing && (
          <>
            {previous.length === 0 && (
              <p className="pt-8 text-center text-slate-500">עוד אין שיחות קודמות. כשתתחיל שיחה חדשה, הקודמת תישמר כאן.</p>
            )}
            {previous.length > 0 && <p className="text-center text-xs text-slate-400">החלק שיחה הצידה כדי למחוק אותה</p>}
            <ul className="space-y-2">
              {previous.map((c) => (
                <li key={c.id}>
                  <SwipeToDelete question="למחוק את השיחה?" onDelete={() => deleteChat(c.id, true)}>
                    <button
                      type="button"
                      onClick={() => setViewingId(c.id)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-start hover:bg-slate-50"
                    >
                      <div className="truncate font-medium text-slate-900">{titleOf(c)}</div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        {whenLabel(c.updated)} · {c.messages.length} הודעות
                      </div>
                    </button>
                  </SwipeToDelete>
                </li>
              ))}
            </ul>
            <p className="pt-2 text-center text-xs text-slate-400">
              {online ? "השיחות נשמרות בענן ומופיעות בכל המכשירים שלך." : "אין חיבור: השיחות יתעדכנו בין המכשירים כשהחיבור יחזור."}
            </p>
          </>
        )}

        {!showNow && viewing && (
          <>
            <div className="flex items-center justify-between gap-2">
              <button type="button" onClick={() => setViewingId(null)} className="rounded-lg px-2 py-1.5 text-sm font-semibold text-indigo-700 hover:bg-indigo-50">
                › חזרה לרשימה
              </button>
              <span className="text-xs text-slate-500">{whenLabel(viewing.updated)}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => continueChat(viewing)}
                disabled={busy}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                המשך שיחה זו
              </button>
              {confirmDeleteId === viewing.id ? (
                <span className="flex items-center gap-1.5 text-sm">
                  <span className="text-slate-500">למחוק?</span>
                  <button type="button" onClick={() => deleteChat(viewing.id)} className="rounded-lg bg-red-600 px-3 py-1.5 text-white">
                    כן
                  </button>
                  <button type="button" onClick={() => setConfirmDeleteId(null)} className="rounded-lg border border-slate-300 px-3 py-1.5">
                    לא
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(viewing.id)}
                  className="rounded-xl border border-red-200 px-4 py-2 text-sm text-red-600"
                >
                  מחק שיחה
                </button>
              )}
            </div>
            <div className="space-y-3 border-t border-slate-100 pt-3">
              <Bubbles messages={viewing.messages} hasPin={hasPin} />
            </div>
          </>
        )}
      </div>

      {showNow && (
        <footer className="border-t border-slate-200 bg-white px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]">
          {!online && <p className="pb-1.5 text-center text-xs text-amber-700">אין חיבור. {AGENT_NAME} עובד רק כשיש אינטרנט, שאר האפליקציה ממשיכה לעבוד.</p>}
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void send(input);
            }}
          >
            <VoiceButton
              onText={(t) => {
                setInput((cur) => (cur ? `${cur} ${t}` : t));
                inputRef.current?.focus();
              }}
              label={`הקלטה ל${AGENT_NAME}`}
              className="h-11 w-11 shrink-0"
            />
            <textarea
              ref={inputRef}
              value={input}
              rows={1}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(min-width: 768px)").matches) {
                  e.preventDefault();
                  void send(input);
                }
              }}
              placeholder="כתוב או הקלט בקשה…"
              enterKeyHint="send"
              className="max-h-36 min-h-11 flex-1 resize-none rounded-2xl border border-slate-300 bg-white px-3.5 py-2.5 text-base leading-snug outline-none focus:border-indigo-500"
            />
            <button
              type="submit"
              disabled={!input.trim() || busy || !online}
              aria-label="שלח"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-lg text-white disabled:opacity-40"
            >
              <span className="inline-block -scale-x-100">➤</span>
            </button>
          </form>
        </footer>
      )}
    </section>
  );
}
