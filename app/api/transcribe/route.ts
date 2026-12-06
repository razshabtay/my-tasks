import { clientIp, rateLimit } from "@/lib/guard";

export const maxDuration = 60;

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const DEFAULT_STT_MODEL = "google/gemini-3.8-flash";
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

  const upstream = await fetch(OPENROUTER_URL, {
    method: "POST",
    signal: req.signal,
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "X-Title": "My Tasks" },
    body: JSON.stringify({
      model: process.env.OPENROUTER_STT_MODEL || DEFAULT_STT_MODEL,
      max_tokens: 1500,
      // Transcription needs no "thinking". Measured on production: the default spent ~270-370 reasoning tokens on a ~20-token
      // answer (about 40% of the wait and ~80% of the cost). Reasoning cannot be switched off on this model, "low" gives 0.
      reasoning: { effort: "low" },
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
  const json = (await upstream.json().catch(() => null)) as { choices?: { message?: { content?: unknown } }[] } | null;
  const content = json?.choices?.[0]?.message?.content;
  const text = typeof content === "string" ? content.trim() : "";
  return Response.json({ text });
}
