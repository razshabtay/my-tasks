"use client";

import { useOnline } from "@/lib/hooks";
import { syncNow, useAppState } from "@/lib/store";
import { cn } from "./ui";

export function SyncBadge({ className }: { className?: string }) {
  const { sync } = useAppState();
  const online = useOnline();

  let dot = "bg-emerald-500";
  let text = "מסונכרן";
  if (!online || sync.status === "offline") {
    dot = "bg-amber-500";
    text = sync.pending ? `לא מחובר · ${sync.pending} שינויים ימתינו לסנכרון` : "לא מחובר · עובד מהמכשיר";
  } else if (sync.status === "syncing") {
    dot = "bg-sky-500 animate-pulse";
    text = "מסנכרן…";
  } else if (sync.status === "error") {
    dot = "bg-red-500";
    text = "בעיית סנכרון · לחץ לניסיון חוזר";
  } else if (sync.pending > 0) {
    dot = "bg-sky-500";
    text = `${sync.pending} שינויים בדרך לענן`;
  }

  return (
    <button
      type="button"
      onClick={() => void syncNow()}
      className={cn("inline-flex items-center gap-2 rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600", className)}
      title="לחץ לסנכרון עכשיו"
    >
      <span className={cn("h-2 w-2 shrink-0 rounded-full", dot)} />
      <span className="truncate">{text}</span>
    </button>
  );
}
