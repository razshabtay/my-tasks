"use client";

import { useEffect, useRef, useState } from "react";
import { compressImage } from "@/lib/image-compress";
import { addAttachment, attachmentsOf, deleteAttachment, getLocalBlob, useAppState } from "@/lib/store";
import type { Attachment } from "@/lib/types";
import { cn, useUI } from "./ui";

/** Local copy if this device has the photo, otherwise the cloud copy. */
function useAttachmentUrl(att: Attachment): string {
  const [local, setLocal] = useState<string | null>(null);
  useEffect(() => {
    let url: string | null = null;
    let cancelled = false;
    getLocalBlob(att.id).then((b) => {
      if (b && !cancelled) {
        url = URL.createObjectURL(b);
        setLocal(url);
      }
    });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [att.id]);
  return local ?? `/api/attachments/${att.id}`;
}

function Thumb({ att, onOpen }: { att: Attachment; onOpen: () => void }) {
  const url = useAttachmentUrl(att);
  return (
    <button type="button" onClick={onOpen} className="h-20 w-20 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="תמונה מצורפת" className="h-full w-full object-cover" />
    </button>
  );
}

function Lightbox({ att, onClose }: { att: Attachment; onClose: () => void }) {
  const url = useAttachmentUrl(att);
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-black/90" onClick={onClose}>
      <div className="flex items-center justify-between p-3" onClick={(e) => e.stopPropagation()}>
        <button type="button" onClick={onClose} className="rounded-lg bg-white/15 px-4 py-2 text-white">
          סגור
        </button>
        {confirm ? (
          <div className="flex items-center gap-2 text-white">
            למחוק את התמונה?
            <button
              type="button"
              onClick={() => {
                deleteAttachment(att.id);
                onClose();
              }}
              className="rounded-lg bg-red-600 px-3 py-2"
            >
              כן, מחק
            </button>
            <button type="button" onClick={() => setConfirm(false)} className="rounded-lg bg-white/15 px-3 py-2">
              לא
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirm(true)} className="rounded-lg bg-white/15 px-4 py-2 text-white">
            מחק
          </button>
        )}
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center p-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt="תמונה מצורפת" className="max-h-full max-w-full object-contain" onClick={(e) => e.stopPropagation()} />
      </div>
    </div>
  );
}

export function Attachments({ taskId }: { taskId: string }) {
  const app = useAppState();
  const { toast } = useUI();
  const list = attachmentsOf(taskId, app);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    try {
      for (const f of Array.from(files)) {
        try {
          await addAttachment(taskId, await compressImage(f));
        } catch {
          toast("לא הצלחתי לעבד את אחת התמונות.");
        }
      }
    } finally {
      setBusy(false);
      if (camera.current) camera.current.value = "";
      if (gallery.current) gallery.current.value = "";
    }
  }

  const opened = list.find((a) => a.id === open);

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => camera.current?.click()}
          className={cn("rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700", busy && "opacity-60")}
          disabled={busy}
        >
          📷 צלם
        </button>
        <button
          type="button"
          onClick={() => gallery.current?.click()}
          className={cn("rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700", busy && "opacity-60")}
          disabled={busy}
        >
          🖼 מהגלריה
        </button>
        <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => void onFiles(e.target.files)} />
        <input ref={gallery} type="file" accept="image/*" multiple hidden onChange={(e) => void onFiles(e.target.files)} />
      </div>
      {list.length > 0 && (
        <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
          {list.map((a) => (
            <Thumb key={a.id} att={a} onOpen={() => setOpen(a.id)} />
          ))}
        </div>
      )}
      {opened && <Lightbox att={opened} onClose={() => setOpen(null)} />}
    </div>
  );
}
