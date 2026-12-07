"use client";

import { createContext, useContext } from "react";

export interface ToastItem {
  id: number;
  text: string;
  actionLabel?: string;
  onAction?: () => void;
  /** about to go: plays its exit */
  leaving?: boolean;
}

export type EditorTarget =
  /** `due`: the day the "+" stands for; left out = today; null = on purpose no date (the undated column). `title`: typed already (in a column's quick-add row) */
  | { kind: "task-new"; spaceId?: string; due?: string | null; title?: string; priority?: string }
  | { kind: "task-edit"; id: string }
  | { kind: "space-new" }
  | { kind: "space-edit"; id: string }
  | { kind: "priorities" }
  | { kind: "inbox" };

export interface UIApi {
  today: string;
  toast: (text: string, action?: { label: string; run: () => void }) => void;
  openEditor: (target: EditorTarget) => void;
  closeEditor: () => void;
  /** a sheet is on its way out (the exit plays, then it is removed) */
  closing: boolean;
  openAgent: () => void;
}

export const UIContext = createContext<UIApi | null>(null);

export function useUI(): UIApi {
  const ctx = useContext(UIContext);
  if (!ctx) throw new Error("useUI outside provider");
  return ctx;
}

export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}
