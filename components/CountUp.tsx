"use client";

import { useEffect, useRef, useState } from "react";
import { countValue, reduceMotion } from "@/lib/motion";

const COUNT_MS = 600;

/** A number that counts up to its value when it first shows, and counts (with a little hop) whenever it changes. */
export function CountUp({ value }: { value: number }) {
  const [shown, setShown] = useState(0);
  const shownRef = useRef(0);
  const lastValue = useRef<number | null>(null);
  const el = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const from = shownRef.current;
    const changed = lastValue.current !== null && lastValue.current !== value;
    lastValue.current = value;
    const show = (n: number) => {
      shownRef.current = n;
      setShown(n);
    };
    let frame = 0;
    if (reduceMotion() || from === value) {
      frame = requestAnimationFrame(() => show(value));
      return () => cancelAnimationFrame(frame);
    }
    if (changed) {
      el.current?.animate([{ scale: 1 }, { scale: 1.4 }, { scale: 1 }], { duration: 420, easing: "cubic-bezier(.34,1.4,.64,1)" });
    }
    const start = performance.now();
    const tick = (now: number) => {
      const t = (now - start) / COUNT_MS;
      show(countValue(from, value, t));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);

  return (
    <span ref={el} className="inline-block tabular-nums">
      {shown}
    </span>
  );
}
