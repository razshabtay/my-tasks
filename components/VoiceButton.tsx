"use client";

import { useEffect, useRef, useState } from "react";
import { MAX_RECORD_SECONDS, blobToWav16k, pickRecorderMime } from "@/lib/audio-wav";
import { queueVoice, transcribe, type VoiceField } from "@/lib/voice";
import { cn, useUI } from "./ui";

interface Props {
  /** receives the transcribed Hebrew text */
  onText: (text: string) => void;
  /** offline fallback: where to put the text once it is transcribed later */
  queueTarget?: { taskId: string; field: VoiceField };
  /** called when a recording was stored for later transcription */
  onQueued?: () => void;
  className?: string;
  label?: string;
}

export function VoiceButton({ onText, queueTarget, onQueued, className, label = "הקלטה" }: Props) {
  const { toast } = useUI();
  const [phase, setPhase] = useState<"idle" | "rec" | "busy">("idle");
  const [secs, setSecs] = useState(0);
  const session = useRef<{ rec: MediaRecorder; stream: MediaStream; chunks: Blob[]; tick: ReturnType<typeof setInterval> } | null>(null);

  useEffect(
    () => () => {
      const s = session.current;
      if (s) {
        clearInterval(s.tick);
        s.rec.onstop = null;
        if (s.rec.state !== "inactive") s.rec.stop();
        s.stream.getTracks().forEach((t) => t.stop());
      }
    },
    [],
  );

  async function start() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      toast("הדפדפן הזה לא תומך בהקלטה.");
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      toast("אין הרשאה למיקרופון. אפשר לאשר בהגדרות הדפדפן.");
      return;
    }
    const mime = pickRecorderMime();
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => void finish(new Blob(chunks, { type: rec.mimeType || mime || "audio/webm" }));
    const startedAt = Date.now();
    const tick = setInterval(() => {
      const s = Math.floor((Date.now() - startedAt) / 1000);
      setSecs(s);
      if (s >= MAX_RECORD_SECONDS) stop();
    }, 250);
    session.current = { rec, stream, chunks, tick };
    setSecs(0);
    setPhase("rec");
    rec.start();
  }

  function stop() {
    const s = session.current;
    if (!s) return;
    clearInterval(s.tick);
    s.stream.getTracks().forEach((t) => t.stop());
    if (s.rec.state !== "inactive") s.rec.stop();
  }

  async function finish(raw: Blob) {
    session.current = null;
    setPhase("busy");
    try {
      if (raw.size < 800) {
        toast("ההקלטה קצרה מדי.");
        return;
      }
      const wav = await blobToWav16k(raw);
      if (!navigator.onLine) {
        if (queueTarget) {
          await queueVoice(wav, queueTarget.taskId, queueTarget.field);
          onQueued?.();
          toast("אין חיבור. ההקלטה נשמרה ותומלל כשיחזור האינטרנט.");
        } else {
          toast("אין חיבור לאינטרנט, אי אפשר לתמלל עכשיו.");
        }
        return;
      }
      const text = await transcribe(wav);
      if (text) onText(text);
      else toast("לא זוהה דיבור. נסה שוב.");
    } catch (e) {
      toast(e instanceof Error && e.message ? e.message : "משהו השתבש בהקלטה.");
    } finally {
      setPhase("idle");
    }
  }

  const rec = phase === "rec";
  return (
    <button
      type="button"
      onClick={rec ? stop : phase === "idle" ? () => void start() : undefined}
      disabled={phase === "busy"}
      aria-label={rec ? "עצור הקלטה" : label}
      title={rec ? "עצור הקלטה" : label}
      className={cn(
        "inline-flex h-9 min-w-9 items-center justify-center gap-1 rounded-full border px-2 text-sm transition",
        rec ? "animate-pulse border-red-500 bg-red-500 text-white" : "border-slate-300 bg-white text-slate-600",
        phase === "busy" && "opacity-60",
        className,
      )}
    >
      {phase === "busy" ? "…" : rec ? `■ ${secs}s` : "🎤"}
    </button>
  );
}
