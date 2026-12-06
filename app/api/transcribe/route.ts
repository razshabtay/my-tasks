import { clientIp, rateLimit } from "@/lib/guard";
import { trackUsage } from "@/lib/usage-server";

export const maxDuration = 60;

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
// Measured on production (2026-12-06): ~1.1 s for a short clip, the fastest audio model tried and also the cheapest.
// Previous default google/gemini-3.8-flash took ~3.7 s. Set OPENROUTER_STT_MODEL to try another one without a code change.
const DEFAULT_STT_MODEL = "google/gemini-2.5-flash-lite";
const MAX_BYTES = 6 * 1024 * 1024;

/**
 * POST raw audio/wav (16kHz mono, made in the browser) -> { text }.
 * Transcribes Hebrew speech through OpenRouter with an audio-capable model.
 */
export async function POST(req: Request) {
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) return Response.json({ error: "חסר מפתח OPENROUTER_API_KEY בהגדרות." }, { status: 503 });

  if (!(await rateLimit(`stt:${clientIp(req)}`, 40, 10 * 60_000))) {
    return Response.json({ error: "יותר מדי בקשות, נסה שוב בעוד כמה דקות." }, { status: 429 });
  }

  const buf = Buffer.from(await req.arrayBuffer());
  if (buf.length < 100 || buf.length > MAX_BYTES) return Response.json({ error: "הקלטה לא תקינה." }, { status: 400 });

  const model = process.env.OPENROUTER_STT_MODEL || DEFAULT_STT_MODEL;
  // Transcription needs no "thinking". The full flash models think by default: gemini-3.8-flash spent ~270-370 reasoning
  // tokens on a ~20-token transcript (about 40% of the wait, ~80% of the cost) and cannot switch it off, but "low" gives 0.
  // The lite and audio models answer straight away (0 reasoning tokens measured without the setting), so they get none.
  const thinks = !/lite|audio/i.test(model);

  const upstream = await fetch(OPENROUTER_URL, {
    method: "POST",
    signal: req.signal,
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "X-Title": "My Tasks" },
    body: JSON.stringify({
      model,
      max_tokens: 1500,
      ...(thinks ? { reasoning: { effort: "low" } } : {}),
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text:
                "תמלל את ההקלטה הבאה במדויק, בעברית (מילים באנגלית או מספרים נשארים כפי שנאמרו). " +
                "החזר אך ורק את הטקסט המתומלל, בלי הקדמה, בלי הסברים ובלי מירכאות. אם אין דיבור ברור החזר מחרוזת ריקה.",
            },
            { type: "input_audio", input_audio: { data: buf.toString("base64"), format: "wav" } },
          ],
        },
      ],
    }),
  }).catch((e) => {
    console.error("transcribe fetch failed", e);
    return null;
  });

  if (!upstream || !upstream.ok) {
    if (upstream) console.error("transcribe error", upstream.status, (await upstream.text().catch(() => "")).slice(0, 500));
    return Response.json({ error: "התמלול נכשל. נסה שוב." }, { status: 502 });
  }
  const json = (await upstream.json().catch(() => null)) as { choices?: { message?: { content?: unknown } }[]; usage?: unknown } | null;
  trackUsage("transcribe", model, json?.usage);
  const content = json?.choices?.[0]?.message?.content;
  const text = typeof content === "string" ? content.trim() : "";
  return Response.json({ text });
}
