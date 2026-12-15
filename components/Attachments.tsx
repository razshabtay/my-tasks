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

/** Biggest file the server accepts (a request body on the host is limited to 4 MB). */
export const MAX_FILE_BYTES = 4 * 1024 * 1024;

const isImage = (a: Attachment) => a.mime.startsWith("image/");

export function fileSize(n: number): string {
  return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}

/** A document attached to a note: tap to download or open it, ✕ (asks first) to remove it. */
function FileChip({ att }: { att: Attachment }) {
  const url = useAttachmentUrl(att);
  const [ask, setAsk] = useState(false);
  const name = att.name || "קובץ";
  return (
    <div className="flex max-w-full items-center gap-2 rounded-lg border border-slate-200 bg-white/80 px-3 py-2 text-sm">
      <a href={url} download={name} className="flex min-w-0 items-center gap-2 text-slate-800">
        <span aria-hidden>📄</span>
        <span className="truncate" dir="auto">{name}</span>
        <span className="shrink-0 text-xs text-slate-400">{fileSize(att.size)}</span>
      </a>
      {ask ? (
        <>
          <button type="button" onClick={() => deleteAttachment(att.id)} className="rounded-md bg-red-600 px-2 py-1 text-xs font-semibold text-white">
            כן, מחק
          </button>
          <button type="button" onClick={() => setAsk(false)} className="rounded-md border border-slate-300 px-2 py-1 text-xs text-slate-600">
            לא
          </button>
        </>
      ) : (
        <button type="button" onClick={() => setAsk(true)} aria-label={`מחיקת ${name} (יבוקש אישור)`} className="px-1 text-slate-400 hover:text-red-600">
          ✕
        </button>
      )}
    </div>
  );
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

/** Photos (and, with `files`, documents) of a task, or of a note when `files` is on. */
export function Attachments({ taskId, files: withFiles = false }: { taskId: string; files?: boolean }) {
  const app = useAppState();
  const { toast } = useUI();
  const list = attachmentsOf(taskId, app);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const docs = useRef<HTMLInputElement>(null);

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    try {
      for (const f of Array.from(files)) {
        try {
          if (f.type.startsWith("image/")) {
            await addAttachment(taskId, await compressImage(f), withFiles ? f.name : undefined);
          } else if (f.size > MAX_FILE_BYTES) {
            toast(`הקובץ "${f.name}" גדול מדי (עד 4 MB).`);
          } else {
            await addAttachment(taskId, f, f.name);
          }
        } catch {
          toast("לא הצלחתי לעבד את אחד הקבצים.");
        }
      }
    } finally {
      setBusy(false);
      if (camera.current) camera.current.value = "";
      if (gallery.current) gallery.current.value = "";
      if (docs.current) docs.current.value = "";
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
        {withFiles && (
          <button
            type="button"
            onClick={() => docs.current?.click()}
            className={cn("rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700", busy && "opacity-60")}
            disabled={busy}
          >
            📎 קובץ
          </button>
        )}
        <input ref={docs} type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,application/pdf,text/plain" multiple hidden onChange={(e) => void onFiles(e.target.files)} />
        <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => void onFiles(e.target.files)} />
        <input ref={gallery} type="file" accept="image/*" multiple hidden onChange={(e) => void onFiles(e.target.files)} />
      </div>
      {list.some(isImage) && (
        <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
          {list.filter(isImage).map((a) => (
            <Thumb key={a.id} att={a} onOpen={() => setOpen(a.id)} />
          ))}
        </div>
      )}
      {list.some((a) => !isImage(a)) && (
        <div className="mt-3 flex flex-wrap gap-2">
          {list.filter((a) => !isImage(a)).map((a) => (
            <FileChip key={a.id} att={a} />
          ))}
        </div>
      )}
      {opened && <Lightbox att={opened} onClose={() => setOpen(null)} />}
    </div>
  );
}
