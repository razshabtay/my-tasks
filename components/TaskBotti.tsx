"use client";

import { useEffect, useState } from "react";
import { useOnline } from "@/lib/hooks";
import { taskMessageForBotti, type TaskContextInput } from "@/lib/taskContext";
import { readPin, savePin } from "./pending";
import { cn, useUI } from "./ui";

/** Ask Botti about this task: the message carries the task's details. Botti answers in its own inbox (a toast tells when it does). */
export function TaskBotti({ task }: { task: TaskContextInput }) {
  const online = useOnline();
  const { toast } = useUI();
  const [open, setOpen] = useState(false);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [text, setText] = useState("");
  const [pinDraft, setPinDraft] = useState("");
  const [hasPin, setHasPin] = useState(() => readPin() !== "");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!open || configured !== null || !online) return;
    let alive = true;
    fetch("/api/agent/status")
      .then((r) => (r.ok ? (r.json() as Promise<{ grok: boolean }>) : null))
      .then((s) => alive && s && setConfigured(s.grok))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [open, configured, online]);

  async function send() {
    const ask = text.trim();
    if (!ask || sending) return;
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
        body: JSON.stringify({ message: taskMessageForBotti(task, ask), pin }),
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
      toast("נשלח לבוטי ✓ התשובה תגיע אליו");
    } catch {
      toast("אין תקשורת עם השרת.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="mb-4 rounded-2xl border border-indigo-200 bg-indigo-50/50">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center gap-2 px-3 py-2.5 text-start">
        <span>🤖</span>
        <span className="flex-1 text-sm font-medium text-indigo-900">היעזר בבוטי לגבי המשימה</span>
        <span className={cn("text-xs text-indigo-700 transition", open && "rotate-180")}>▾</span>
      </button>
      {open && (
        <div className="border-t border-indigo-100 px-3 pb-3 pt-2">
          {configured === false ? (
            <p className="text-sm text-slate-500">החיבור לבוטי עוד לא הוגדר בשרת.</p>
          ) : (
            <>
              <p className="mb-1.5 text-xs text-slate-500">בוטי יקבל את פרטי המשימה יחד עם מה שתכתוב. התשובה שלו מגיעה לתיבה של בוטי, ותופיע הודעה כשהיא מגיעה.</p>
              <textarea
                value={text}
                rows={2}
                onChange={(e) => setText(e.target.value)}
                placeholder="מה לבקש מבוטי לגבי המשימה הזו?"
                className="w-full resize-none rounded-xl border border-slate-300 bg-white px-3 py-2 text-base outline-none focus:border-indigo-500"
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
                  disabled={!text.trim() || sending || !online}
                  onClick={() => void send()}
                  className="flex-1 rounded-xl bg-indigo-600 px-4 py-2.5 font-semibold text-white disabled:opacity-40"
                >
                  {sending ? "שולח…" : "שלח לבוטי"}
                </button>
              </div>
              {!online && <p className="mt-1.5 text-xs text-amber-700">אין חיבור לאינטרנט.</p>}
            </>
          )}
        </div>
      )}
    </div>
  );
}
