"use client";

import { useState } from "react";
import { cn } from "./ui";

/** An action the agent parked until the user approves it. Shared by the chat and the Botti inbox. */
export interface PendingCard {
  id: string;
  tool: string;
  summary: string;
  count: number;
  preview: string[];
  requiresPin: boolean;
  state: "idle" | "busy" | "done" | "rejected" | "expired";
  needPin?: boolean;
  error?: string;
}

const PIN_KEY = "actions-pin";

export function readPin(): string {
  try {
    return localStorage.getItem(PIN_KEY) ?? "";
  } catch {
    return "";
  }
}

export function savePin(pin: string) {
  try {
    if (pin) localStorage.setItem(PIN_KEY, pin);
    else localStorage.removeItem(PIN_KEY);
  } catch {
    /* private mode: the PIN just won't be remembered */
  }
}

/** POST /api/agent/confirm. Returns what the card should become, and what to tell the user. */
export async function decideCard(
  card: PendingCard,
  approve: boolean,
  pin?: string,
): Promise<{ ok: true; message: string; changed: boolean } | { ok: false; error: string; needPin: boolean; expired: boolean }> {
  try {
    const res = await fetch("/api/agent/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: card.id, approve, pin: pin ?? readPin() }),
    });
    const data = (await res.json().catch(() => ({}))) as { message?: string; changed?: boolean; error?: string; needPin?: boolean };
    if (!res.ok) {
      if (data.needPin) savePin("");
      return { ok: false, error: data.error ?? "הפעולה נכשלה.", needPin: !!data.needPin, expired: res.status === 410 || res.status === 404 };
    }
    if (approve && card.requiresPin && pin) savePin(pin);
    return { ok: true, message: data.message ?? (approve ? "בוצע." : "בוטל."), changed: !!data.changed };
  } catch {
    return { ok: false, error: "אין תקשורת עם השרת.", needPin: false, expired: false };
  }
}

const TASK_TOOLS = new Set(["add_tasks", "update_tasks", "delete_tasks"]);

function cardTitle(card: PendingCard): string {
  if (TASK_TOOLS.has(card.tool)) return card.count === 1 ? "זה ישנה משימה אחת" : `זה ישנה ${card.count} משימות`;
  if (card.tool === "arrange_tasks") return "סידור משימות";
  if (card.tool === "send_gmail") return "שליחת מייל";
  if (card.tool === "delegate_to_grok") return "הוראה לבוטי";
  return "פעולה חיצונית";
}

export function PendingCardView({
  card,
  storedPin,
  onApprove,
  onReject,
  settledText,
}: {
  card: PendingCard;
  storedPin: boolean;
  onApprove: (pin?: string) => void;
  onReject: () => void;
  /** overrides the line shown once the card is settled (for example what was done) */
  settledText?: string;
}) {
  const [pin, setPin] = useState("");
  const settled = card.state === "done" || card.state === "rejected" || card.state === "expired";
  const askPin = card.requiresPin && (!storedPin || card.needPin);
  const isDelete = card.tool === "delete_tasks";
  const settledLine = settledText ?? (card.state === "done" ? "✓ אושר" : card.state === "expired" ? "⌛ פג תוקף" : "✕ לא אושר");

  return (
    <div className={cn("w-full max-w-[92%] rounded-2xl border p-3", isDelete ? "border-red-300 bg-red-50" : "border-amber-300 bg-amber-50", settled && "opacity-60")}>
      <div className="mb-1 font-bold text-slate-900">{cardTitle(card)}</div>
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
        <p className="mt-2 text-sm font-semibold text-slate-700">{settledLine}</p>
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
