import { query } from "@/lib/db";

export const maxDuration = 30;
const MAX_BYTES = 4 * 1024 * 1024;

type Ctx = { params: Promise<{ id: string }> };

/** Photo bytes. Images never change once uploaded, so they can be cached for good. */
export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const rows = await query<{ mime: string; name: string | null; data: Buffer | null }>(
    "SELECT mime, name, data FROM attachments WHERE id = $1 AND deleted = false",
    [id],
  );
  const row = rows[0];
  if (!row || !row.data) return new Response("not found", { status: 404 });
  const headers: Record<string, string> = {
    "Content-Type": row.mime,
    "Cache-Control": "private, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
  };
  // a document is only ever a download (never shown by the browser inside this site)
  if (!row.mime.startsWith("image/")) {
    headers["Content-Disposition"] = `attachment; filename*=UTF-8''${encodeURIComponent(row.name || "file")}`;
    headers["Content-Security-Policy"] = "sandbox";
  }
  return new Response(new Uint8Array(row.data), { headers });
}

/** Upload the bytes of an attachment whose metadata row was already synced. */
export async function PUT(req: Request, { params }: Ctx) {
  const { id } = await params;
  const buf = Buffer.from(await req.arrayBuffer());
  if (!buf.length || buf.length > MAX_BYTES) return new Response("bad size", { status: 413 });
  const rows = await query<{ id: string }>(
    "UPDATE attachments SET data = $2, size = $3 WHERE id = $1 AND deleted = false RETURNING id",
    [id, buf, buf.length],
  );
  if (!rows.length) return new Response("unknown attachment", { status: 404 });
  return Response.json({ ok: true });
}
