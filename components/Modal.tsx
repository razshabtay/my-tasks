"use client";

import { useCallback, useEffect, useState } from "react";
import { reduceMotion } from "@/lib/motion";
import { cn, useUI } from "./ui";

/** how long a sheet's exit plays before it is removed */
const EXIT_MS = 180;

export function Modal({
  title,
  onClose,
  stacked = false,
  children,
}: {
  title: string;
  onClose: () => void;
  /** opened on top of another modal: sits above it and takes the Escape key for itself */
  stacked?: boolean;
  children: React.ReactNode;
}) {
  const { closing } = useUI();
  // a sheet that closes through the app (save, cancel) is told by `closing`; one stacked on another closes itself, so it plays its own exit
  const [leavingSelf, setLeavingSelf] = useState(false);
  const leaving = closing || leavingSelf;

  const close = useCallback(() => {
    if (!stacked || reduceMotion()) {
      onClose();
      return;
    }
    setLeavingSelf(true);
    window.setTimeout(onClose, EXIT_MS);
  }, [onClose, stacked]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (stacked) e.stopPropagation();
      close();
    };
    window.addEventListener("keydown", onKey, stacked);
    return () => window.removeEventListener("keydown", onKey, stacked);
  }, [close, stacked]);

  return (
    <div
      className={cn(
        "fixed inset-0 flex items-end justify-center bg-black/40 md:items-center",
        stacked ? "z-[60]" : "z-50",
        leaving ? "fx-backdrop-out" : "fx-backdrop-in",
      )}
      onMouseDown={close}
    >
      <div
        role="dialog"
        aria-label={title}
        onMouseDown={(e) => e.stopPropagation()}
        className={cn(
          "max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl md:max-w-lg md:rounded-2xl md:pb-5",
          leaving ? "fx-sheet-out" : "fx-sheet-in",
        )}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900">{title}</h2>
          {/* a big ✕ (44px touch target, the minimum a finger hits reliably); the negative margin keeps the header as tall as before */}
          <button
            type="button"
            onClick={close}
            aria-label="סגור"
            className="-my-2 flex h-11 w-11 items-center justify-center rounded-full text-3xl leading-none text-slate-500 hover:bg-slate-100 active:bg-slate-100"
          >
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mb-4">
      <div className="mb-1.5 text-xs font-medium text-slate-500">{label}</div>
      {children}
    </div>
  );
}
