"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useOnline, type Route } from "@/lib/hooks";
import { activeSpaces, syncNow, useAppState } from "@/lib/store";
import { VoiceButton } from "./VoiceButton";
import { cn, useUI } from "./ui";

interface PendingCard {
  id: string;
  tool: string;
  summary: string;
  count: number;
  preview: string[];
  requiresPin: boolean;
  state: "idle" | "busy" | "done" | "rejected";
  needPin?: boolean;
  error?: string;
}

interface Msg {
  id: number;
  role: "user" | "assistant";
  text: string;
  kind?: "error";
  cards?: PendingCard[];
}

interface AgentStatus {
  pinSet: boolean;
  grok: boolean;
  gmail: { configured: boolean; connected: boolean };
  agent: boolean;
}

const PIN_KEY = "actions-pin";
const SUGGESTIONS = ["מה המשימות הכי חשובות?", "מה באיחור?", "מה יש לי השבוע?"];

/** The model sometimes slips in Markdown; the chat shows plain text. */
function plain(s: string): string {
  return s.replace(/\*\*(.+?)\*\*/g, "$1").replace(/^#{1,6}\s+/gm, "").replace(/^\s*[*]\s+/gm, "- ");
}

function readPin(): string {
  try {
    return localStorage.getItem(PIN_KEY) ?? "";
  } catch {
    return "";
  }
}

function savePin(pin: string) {
  try {
    if (pin) localStorage.setItem(PIN_KEY, pin);
    else localStorage.removeItem(PIN_KEY);
  } catch {
    /* private mode: the PIN just won't be remembered */
  }
}

export function AgentChat({ open, onClose, route }: { open: boolean; onClose: () => void; route: Route }) {
  const app = useAppState();
  const online = useOnline();
  const { today, toast } = useUI();
  const spaces = useMemo(() => activeSpaces(app), [app]);

  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [scopePanel, setScopePanel] = useState(false);
  const [connPanel, setConnPanel] = useState(false);
  const [status, setStatus] = useState<AgentStatus | null>(null);
  const [pinDraft, setPinDraft] = useState("");
  // AgentChat is only ever rendered on the client (AppShell waits for the local store), so reading localStorage here is safe
  const [hasPin, setHasPin] = useState(() => readPin() !== "");
  const nextId = useRef(1);
  const scroller = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // The chosen scope belongs to the screen it was chosen on; moving elsewhere goes back to automatic.
  const routeKey = route.name === "space" ? `s:${route.id}` : "dash";
  const [override, setOverride] = useState<{ key: string; ids: string[] } | null>(null);
  const activeOverride = override && override.key === routeKey ? override.ids : null;
  const spaceIds = spaces.map((s) => s.id);
  const autoIds = route.name === "space" && spaceIds.includes(route.id) ? [route.id] : spaceIds;
  const scopeIds = (activeOverride ?? autoIds).filter((id) => spaceIds.includes(id));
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
    setOverride({ key: routeKey, ids: spaceIds.filter((x) => cur.has(x)) });
  }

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
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, busy, open]);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [input, open]);

  function addMsg(m: Omit<Msg, "id">): number {
    const id = nextId.current++;
    setMessages((cur) => [...cur.slice(-60), { ...m, id }]);
    return id;
  }

  async function send(text: string) {
    const clean = text.trim();
    if (!clean || busy) return;
    if (!navigator.onLine) {
      toast("הסוכן עובד רק עם חיבור לאינטרנט.");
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
    try {
      const res = await fetch("/api/agent/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: card.id, approve, pin: pin ?? readPin() }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string; changed?: boolean; error?: string; needPin?: boolean };
      if (!res.ok) {
        if (data.needPin) {
          savePin("");
          setHasPin(false);
        }
        patchCard(msgId, card.id, { state: "idle", needPin: data.needPin || card.needPin, error: data.error ?? "הפעולה נכשלה." });
        return;
      }
      if (approve && card.requiresPin && pin) {
        savePin(pin);
        setHasPin(true);
      }
      patchCard(msgId, card.id, { state: approve ? "done" : "rejected" });
      addMsg({ role: "assistant", text: data.message ?? (approve ? "בוצע." : "בוטל.") });
      if (data.changed) await syncNow();
    } catch {
      patchCard(msgId, card.id, { state: "idle", error: "אין תקשורת עם השרת." });
    }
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

  return (
    <section
      aria-label="הסוכן"
      className={cn(
        "fixed inset-0 z-50 flex-col bg-white md:inset-y-0 md:left-0 md:right-auto md:w-[420px] md:border-r md:border-slate-200 md:shadow-2xl",
        open ? "flex" : "hidden",
      )}
      style={{ height: "100dvh" }}
    >
      <header className="border-b border-slate-200 pt-[env(safe-area-inset-top)]">
        <div className="flex items-center justify-between gap-2 px-4 py-2.5">
          <div className="flex items-center gap-2 font-bold text-slate-900">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-indigo-600 to-violet-600 text-white">✨</span>
            הסוכן
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setConnPanel((v) => !v);
                setScopePanel(false);
              }}
              aria-label="חיבורים"
              className={cn("h-9 w-9 rounded-full text-lg", connPanel ? "bg-slate-200" : "hover:bg-slate-100")}
            >
              ⚙
            </button>
            <button type="button" onClick={onClose} aria-label="סגור" className="h-9 w-9 rounded-full text-lg hover:bg-slate-100">
              ✕
            </button>
          </div>
        </div>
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

        {scopePanel && (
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
              <button type="button" className="font-semibold text-indigo-700" onClick={() => setOverride({ key: routeKey, ids: spaceIds })}>
                כל המרחבים
              </button>
              <button type="button" className="text-slate-600" onClick={() => setOverride(null)}>
                אוטומטי (לפי המסך)
              </button>
            </div>
            <p className="mt-2 text-xs text-slate-500">הסוכן רואה ומשנה רק משימות במרחבים שמסומנים כאן.</p>
          </div>
        )}

        {connPanel && (
          <div className="space-y-2 border-t border-slate-100 bg-slate-50 px-4 py-3 text-sm">
            <div className="flex justify-between">
              <span>סוכן (AI)</span>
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
        {messages.length === 0 && (
          <div className="space-y-3 pt-4 text-center">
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

        {messages.map((m) => (
          <div key={m.id} className={cn("flex flex-col gap-2", m.role === "user" ? "items-start" : "items-end")}>
            {m.text && (
              <div
                className={cn(
                  "max-w-[88%] whitespace-pre-wrap rounded-2xl px-3.5 py-2 text-[15px] leading-relaxed",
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
                onApprove={(pin) => void decide(m.id, c, true, pin)}
                onReject={() => void decide(m.id, c, false)}
              />
            ))}
          </div>
        ))}

        {busy && (
          <div className="flex justify-end">
            <div className="rounded-2xl rounded-ee-sm bg-slate-100 px-4 py-2 text-slate-500">
              <span className="animate-pulse">חושב…</span>
            </div>
          </div>
        )}
      </div>

      <footer className="border-t border-slate-200 bg-white px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]">
        {!online && <p className="pb-1.5 text-center text-xs text-amber-700">אין חיבור. הסוכן עובד רק כשיש אינטרנט, שאר האפליקציה ממשיכה לעבוד.</p>}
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
            label="הקלטה לסוכן"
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
    </section>
  );
}

function PendingCardView({
  card,
  storedPin,
  onApprove,
  onReject,
}: {
  card: PendingCard;
  storedPin: boolean;
  onApprove: (pin?: string) => void;
  onReject: () => void;
}) {
  const [pin, setPin] = useState("");
  const settled = card.state === "done" || card.state === "rejected";
  const askPin = card.requiresPin && (!storedPin || card.needPin);
  const isDelete = card.tool === "delete_tasks";
  const title = card.tool === "add_tasks" || card.tool === "update_tasks" || card.tool === "delete_tasks" ? `זה ישנה ${card.count} משימות` : "פעולה חיצונית";

  return (
    <div className={cn("w-full max-w-[92%] rounded-2xl border p-3", isDelete ? "border-red-300 bg-red-50" : "border-amber-300 bg-amber-50", settled && "opacity-60")}>
      <div className="mb-1 font-bold text-slate-900">{title}</div>
      <div className="text-sm text-slate-800">{card.summary}</div>
      {card.preview.length > 0 && (
        <ul className="mt-1.5 space-y-0.5 text-sm text-slate-600">
          {card.preview.map((p, i) => (
            <li key={i} className="truncate">
              • {p}
            </li>
          ))}
          {card.count > card.preview.length && card.tool.endsWith("_tasks") && <li className="text-slate-500">ועוד {card.count - card.preview.length}…</li>}
        </ul>
      )}
      {card.error && <p className="mt-2 text-sm font-medium text-red-700">{card.error}</p>}
      {settled ? (
        <p className="mt-2 text-sm font-semibold text-slate-700">{card.state === "done" ? "✓ אושר" : "✕ לא אושר"}</p>
      ) : (
        <>
          {askPin && (
            <input
              type="password"
              inputMode="numeric"
              autoComplete="off"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="הזן PIN"
              className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-center"
            />
          )}
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              disabled={card.state === "busy" || (askPin && !pin.trim())}
              onClick={() => onApprove(askPin ? pin.trim() : undefined)}
              className={cn("flex-1 rounded-xl px-4 py-2.5 font-semibold text-white disabled:opacity-50", isDelete ? "bg-red-600" : "bg-emerald-600")}
            >
              {card.state === "busy" ? "…" : "מאשר"}
            </button>
            <button
              type="button"
              disabled={card.state === "busy"}
              onClick={onReject}
              className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2.5 font-semibold text-slate-700 disabled:opacity-50"
            >
              לא מאשר
            </button>
          </div>
        </>
      )}
    </div>
  );
}
