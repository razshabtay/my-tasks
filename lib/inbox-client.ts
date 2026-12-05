"use client";

import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { INBOX_KEY, attentionCount, readInbox, type InboxItem } from "./inbox";
import { useAppState } from "./store";

/** When this device last looked at what Botti sent. Per device: each phone / computer keeps its own count. */
const SEEN_KEY = "inbox-seen";
const listeners = new Set<() => void>();

function readSeen(): number {
  try {
    return Number(localStorage.getItem(SEEN_KEY)) || 0;
  } catch {
    return 0;
  }
}

function subscribeSeen(cb: () => void) {
  listeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}

/** Marks everything up to `at` as seen. `at` is a server timestamp (the newest item's), so device clocks never matter. */
export function markInboxSeen(at: number) {
  if (at <= readSeen()) return;
  try {
    localStorage.setItem(SEEN_KEY, String(at));
  } catch {
    /* private mode: the badge just comes back next time */
  }
  listeners.forEach((l) => l());
}

export function newestIncoming(items: InboxItem[]): number {
  return items.reduce((max, i) => (i.direction === "in" && i.created_at > max ? i.created_at : max), 0);
}

export function useInbox(): { items: InboxItem[]; attention: number; seenAt: number } {
  const saved = useAppState().settings[INBOX_KEY]?.value;
  const items = useMemo(() => readInbox(saved), [saved]);
  const seenAt = useSyncExternalStore(subscribeSeen, readSeen, () => 0);
  return { items, attention: attentionCount(items, seenAt), seenAt };
}

/**
 * Tells the user when Botti sent something new while the app is open (or while it was closed, once it syncs).
 * The first snapshot is taken silently, so opening the app never toasts for old messages.
 */
export function useInboxToasts(ready: boolean, onNew: (count: number, last: InboxItem) => void) {
  const { items, seenAt } = useInbox();
  const known = useRef<Set<string> | null>(null);
  const cb = useRef(onNew);
  useEffect(() => {
    cb.current = onNew;
  });
  useEffect(() => {
    if (!ready) return;
    if (known.current === null) {
      known.current = new Set(items.map((i) => i.id));
      return;
    }
    const fresh = items.filter((i) => !known.current!.has(i.id));
    for (const i of fresh) known.current.add(i.id);
    const incoming = fresh.filter((i) => i.direction === "in" && i.created_at > seenAt);
    if (incoming.length) cb.current(incoming.length, incoming[0]);
  }, [ready, items, seenAt]);
}
