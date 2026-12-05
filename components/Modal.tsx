"use client";

import { useEffect } from "react";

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
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (stacked) e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, stacked);
    return () => window.removeEventListener("keydown", onKey, stacked);
  }, [onClose, stacked]);

  return (
    <div
      className={`fixed inset-0 ${stacked ? "z-[60]" : "z-50"} flex items-end justify-center bg-black/40 md:items-center`}
      onMouseDown={onClose}
    >
      <div
        role="dialog"
        aria-label={title}
        onMouseDown={(e) => e.stopPropagation()}
        className="max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl md:max-w-lg md:rounded-2xl md:pb-5"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900">{title}</h2>
          <button type="button" onClick={onClose} aria-label="סגור" className="rounded-full px-2 py-1 text-xl text-slate-400">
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
