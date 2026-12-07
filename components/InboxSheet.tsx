"use client";

import { useEffect, useState } from "react";
import type { InboxItem, InboxPending } from "@/lib/inbox";
import { markInboxSeen, newestIncoming, useInbox } from "@/lib/inbox-client";
import { useOnline } from "@/lib/hooks";
import { syncNow } from "@/lib/store";
import { Modal } from "./Modal";
import { PendingCardView, decideCard, readPin, savePin, type PendingCard } from "./pending";
import { cn, useUI } from "./ui";

interface Status {
  grok: boolean;
  grokInbound: boolean;
  pinSet: boolean;
}

const when = (ms: number) =>
  new Date(ms).toLocaleString("he-IL", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" });

/** What the server recorded about a request, as the card the chat uses. Local state (busy / error) sits on top. */
function toCard(p: InboxPending, local: Partial<PendingCard> | undefined): PendingCard {
  const state = p.state === "approved" ? "done" : p.state === "rejected" ? "rejected" : p.state === "expired" ? "expired" : "idle";
  return {
    id: p.id,
    tool: p.tool,
    summary: p.summary,
    count: p.count,
    preview: p.preview,
    requiresPin: p.requiresPin,
    state,
    ...local,
  };
}

/** The conversation with Botti: what it sent in (tasks it added, requests waiting for you), and what you sent to it. */
export function InboxSheet({ onClose }: { onClose: () => void }) {
  const { items } = useInbox();
  const online = useOnline();
  const { toast } = useUI();
  const [status, setStatus] = useState<Status | null>(null);
  const [text, setText] = useState("");
  const [pinDraft, setPinDraft] = useState("");
  const [hasPin, setHasPin] = useState(() => readPin() !== "");
  const [sending, setSending] = useState(false);
  const [local, setLocal] = useState<Record<string, Partial<PendingCard>>>({});
  const [confirmClear, setConfirmClear] = useState(false);

  // everything Botti sent up to now counts as seen while this sheet is open
  const newest = newestIncoming(items);
  useEffect(() => markInboxSeen(newest), [newest]);

  // pick up new messages while the sheet is open
  useEffect(() => {
    if (!online) return;
    const t = setInterval(() => void syncNow(), 20_000);
    void syncNow();
    return () => clearInterval(t);
  }, [online]);

  useEffect(() => {
    if (!online) return;
    let alive = true;
    fetch("/api/agent/status")
      .then((r) => (r.ok ? (r.json() as Promise<Status>) : null))
      .then((s) => alive && s && setStatus(s))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [online]);

  function patchCard(id: string, patch: Partial<PendingCard>) {
    setLocal((cur) => ({ ...cur, [id]: { ...cur[id], ...patch } }));
  }

  async function decide(card: PendingCard, approve: boolean, pin?: string) {
    if (card.state === "busy") return;
    patchCard(card.id, { state: "busy", error: undefined });
    const out = await decideCard(card, approve, pin);
    if (!out.ok) {
      if (out.needPin) setHasPin(false);
      patchCard(card.id, out.expired ? { state: "expired", error: out.error } : { state: "idle", needPin: out.needPin || card.needPin, error: out.error });
      void syncNow();
      return;
    }
    if (approve && card.requiresPin && pin) setHasPin(true);
    patchCard(card.id, { state: approve ? "done" : "rejected", error: undefined });
    toast(out.message);
    await syncNow(); // the server already updated the item; this brings that (and any changed tasks) here
  }

  async function send() {
    const message = text.trim();
    if (!message || sending) return;
    const pin = pinDraft.trim() || readPin();
    if (!pin) {
      toast("הזן את ה-PIN קודם.");
      return;
    }
    setSending(true);
    try {
      const res = await fetch("/api/grok/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, pin }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; needPin?: boolean };
      if (!res.ok) {
        if (data.needPin) {
          savePin("");
          setHasPin(false);
        }
        toast(data.error ?? "השליחה נכשלה.");
        return;
      }
      if (pinDraft.trim()) {
        savePin(pin);
        setHasPin(true);
        setPinDraft("");
      }
      setText("");
      toast("נשלח לבוטי ✓");
      await syncNow();
    } catch {
      toast("אין תקשורת עם השרת.");
    } finally {
      setSending(false);
    }
  }

  async function remove(body: { id: string } | { all: true }) {
    if (!online) {
      toast("אפשר למחוק רק כשיש חיבור לאינטרנט.");
      return;
    }
    try {
      const res = await fetch("/api/inbox", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok) {
        toast("המחיקה נכשלה.");
        return;
      }
      await syncNow();
    } catch {
      toast("אין תקשורת עם השרת.");
    }
  }

  const canSend = !!status?.grok;

  return (
    <Modal title="בוטי" onClose={onClose}>
      <div className="mb-4 rounded-2xl border border-slate-200 bg-slate-50 p-3">
        {status && !status.grok ? (
          <p className="text-sm text-slate-500">החיבור לבוטי עוד לא הוגדר בשרת, אז אי אפשר לשלוח אליו מכאן.</p>
        ) : (
          <>
            <textarea
              value={text}
              rows={2}
              disabled={!canSend}
              onChange={(e) => setText(e.target.value)}
              placeholder="כתוב לבוטי: הוראה, בקשה או תזכורת…"
              className="w-full resize-none rounded-xl border border-slate-300 bg-white px-3 py-2 text-base outline-none focus:border-indigo-500 disabled:opacity-50"
            />
            <div className="mt-2 flex items-center gap-2">
              {!hasPin && (
                <input
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  value={pinDraft}
                  onChange={(e) => setPinDraft(e.target.value)}
                  placeholder="PIN"
                  className="w-24 rounded-lg border border-slate-300 bg-white px-3 py-2 text-center"
                />
              )}
              <button
                type="button"
                disabled={!canSend || !text.trim() || sending || !online}
                onClick={() => void send()}
                className="flex-1 rounded-xl bg-indigo-600 px-4 py-2.5 font-semibold text-white disabled:opacity-40"
              >
                {sending ? "שולח…" : "שלח לבוטי"}
              </button>
            </div>
            {!online && <p className="mt-1.5 text-xs text-amber-700">אין חיבור לאינטרנט.</p>}
          </>
        )}
        {status && !status.grokInbound && (
          <p className="mt-2 text-xs text-slate-500">בוטי עוד לא יכול לשלוח הודעות לאפליקציה (חסר מפתח בשרת).</p>
        )}
      </div>

      {items.length === 0 ? (
        <p className="py-6 text-center text-sm leading-relaxed text-slate-500">
          עוד אין הודעות. כאן יופיע מה שבוטי שולח לאפליקציה (משימות ותזכורות נכנסות לבד, כל דבר אחר מחכה לאישור שלך), ומה ששלחת אליו.
        </p>
      ) : (
        <ul className="space-y-3">
          {items.map((item) => (
            <ItemView key={item.id} item={item} local={local} hasPin={hasPin} onDecide={decide} onRemove={() => void remove({ id: item.id })} />
          ))}
        </ul>
      )}

      {items.length > 1 && (
        <div className="mt-4 text-center">
          {confirmClear ? (
            <span className="inline-flex items-center gap-3 text-sm">
              <span className="text-slate-600">למחוק את כל ההודעות?</span>
              <button
                type="button"
                className="font-semibold text-red-600"
                onClick={() => {
                  setConfirmClear(false);
                  void remove({ all: true });
                }}
              >
                כן, מחק
              </button>
              <button type="button" className="text-slate-500" onClick={() => setConfirmClear(false)}>
                ביטול
              </button>
            </span>
          ) : (
            <button type="button" className="text-sm text-slate-500 underline" onClick={() => setConfirmClear(true)}>
              נקה הכול
            </button>
          )}
        </div>
      )}
    </Modal>
  );
}

function ItemView({
  item,
  local,
  hasPin,
  onDecide,
  onRemove,
}: {
  item: InboxItem;
  local: Record<string, Partial<PendingCard>>;
  hasPin: boolean;
  onDecide: (card: PendingCard, approve: boolean, pin?: string) => void;
  onRemove: () => void;
}) {
  const incoming = item.direction === "in";
  const [asking, setAsking] = useState(false); // "delete this message?" is showing
  return (
    <li className={cn("rounded-2xl border p-3", incoming ? "border-indigo-200 bg-indigo-50/60" : "border-slate-200 bg-white")}>
      <div className="mb-1 flex items-center gap-2 text-xs text-slate-500">
        <span className="font-semibold text-slate-700">{incoming ? "🤖 בוטי כתב" : "➤ שלחת לבוטי"}</span>
        <span className="flex-1">{when(item.created_at)}</span>
        {asking ? (
          <span className="flex items-center gap-1.5 text-sm">
            <span className="text-slate-600">למחוק?</span>
            <button
              type="button"
              onClick={() => {
                setAsking(false);
                onRemove();
              }}
              className="rounded-lg bg-red-600 px-3 py-1 font-medium text-white"
            >
              כן, מחק
            </button>
            <button type="button" onClick={() => setAsking(false)} className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-slate-700">
              לא
            </button>
          </span>
        ) : (
          <button
            type="button"
            onClick={() => setAsking(true)}
            aria-label="מחק הודעה"
            className="rounded-full px-1.5 py-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            ✕
          </button>
        )}
      </div>
      <p className="whitespace-pre-wrap text-[0.9375rem] leading-relaxed text-slate-900">{item.text}</p>
      {item.added.length > 0 && (
        <div className="mt-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          <div className="font-semibold">✓ נוספו משימות</div>
          <ul className="mt-0.5 space-y-0.5">
            {item.added.map((t, i) => (
              <li key={i}>• {t}</li>
            ))}
          </ul>
        </div>
      )}
      {item.reply && <p className="mt-2 text-sm text-slate-600">{item.reply}</p>}
      {item.pending.length > 0 && (
        <div className="mt-2 space-y-2">
          {item.pending.map((p) => (
            <PendingCardView
              key={p.id}
              card={toCard(p, local[p.id])}
              storedPin={hasPin}
              settledText={p.state === "approved" ? `✓ אושר${p.message ? `: ${p.message}` : ""}` : undefined}
              onApprove={(pin) => onDecide(toCard(p, local[p.id]), true, pin)}
              onReject={() => onDecide(toCard(p, local[p.id]), false)}
            />
          ))}
        </div>
      )}
    </li>
  );
}
