"use client";

import { useSyncExternalStore } from "react";
import { todayStr } from "./dates";

/* ------------------------------------------------------------ hash router */
// One document only (`/`) so the whole app works offline: navigation lives in the URL hash.

export type Route = { name: "dashboard" } | { name: "thoughts" } | { name: "space"; id: string };

function subscribeHash(cb: () => void) {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
}

export function parseHash(hash: string): Route {
  if (/^#\/thoughts\/?$/.test(hash)) return { name: "thoughts" };
  const m = /^#\/s\/([^/]+)/.exec(hash);
  return m ? { name: "space", id: decodeURIComponent(m[1]) } : { name: "dashboard" };
}

export function useHash(): string {
  return useSyncExternalStore(
    subscribeHash,
    () => window.location.hash,
    () => "",
  );
}

export function go(route: Route) {
  window.location.hash = route.name === "space" ? `#/s/${encodeURIComponent(route.id)}` : route.name === "thoughts" ? "#/thoughts" : "#/";
}

/* ------------------------------------------------------------------ today */

function subscribeClock(cb: () => void) {
  const i = setInterval(cb, 30_000);
  document.addEventListener("visibilitychange", cb);
  return () => {
    clearInterval(i);
    document.removeEventListener("visibilitychange", cb);
  };
}

/** Today's date (local), refreshed when the day changes while the app stays open. */
export function useToday(): string {
  return useSyncExternalStore(subscribeClock, () => todayStr(), () => "2000-01-01");
}

/* ---------------------------------------------------------------- online */

function subscribeOnline(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

export function useOnline(): boolean {
  return useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
}
