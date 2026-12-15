import { markdownToPlain } from "./noteMarkdown";
import { noteTitle } from "./notes";
import { attachmentsOf, getLocalBlob } from "./store";

export type ShareResult = "shared" | "copied" | "cancelled" | "failed";

/** The note as plain text for sharing: no Markdown marks, bullets and ticks as signs. */
export function noteShareText(text: string): string {
  return markdownToPlain(text).trim();
}

/** The extension that goes with a stored photo type, for photos that have no name. */
function photoName(mime: string, i: number): string {
  const ext = mime.split("/")[1]?.replace("jpeg", "jpg") ?? "jpg";
  return `תמונה-${i + 1}.${ext}`;
}

/**
 * Shares a note with the device's share sheet (text plus its photos and files when the device can send them), or copies the text to the
 * clipboard when there is no share sheet (a desktop browser).
 */
export async function shareNote(noteId: string, text: string): Promise<ShareResult> {
  const body = noteShareText(text);
  const title = noteTitle(text);
  const files: File[] = [];
  let i = 0;
  for (const a of attachmentsOf(noteId)) {
    try {
      const blob = (await getLocalBlob(a.id)) ?? (await fetch(`/api/attachments/${encodeURIComponent(a.id)}`).then((r) => (r.ok ? r.blob() : null)));
      if (blob) files.push(new File([blob], a.name || photoName(a.mime, i++), { type: a.mime }));
    } catch {
      /* a file that cannot be read is left out */
    }
  }
  try {
    if (typeof navigator.share === "function") {
      const data: ShareData = { title, text: body };
      if (files.length && navigator.canShare?.({ files })) data.files = files;
      await navigator.share(data);
      return "shared";
    }
    await navigator.clipboard.writeText(body);
    return "copied";
  } catch (e) {
    return (e as { name?: string }).name === "AbortError" ? "cancelled" : "failed";
  }
}
