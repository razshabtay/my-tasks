"use client";

import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { reduceMotion, swingStep, swingTarget } from "@/lib/motion";

/** how the card rests in the hand, in degrees */
const REST = 1.5;

/**
 * The card held in the hand while dragging: it hops up when picked and then swings like jelly (a spring on its angle)
 * as the hand moves sideways, leaning into the direction and wobbling back when the hand stops.
 * `pointerX` is the hand's real position, kept by the board.
 */
export function DragCard({ pointerX, width, children }: { pointerX: RefObject<number | null>; width?: number; children: ReactNode }) {
  const el = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = el.current;
    if (!node || reduceMotion()) return;
    let raf = 0;
    let last = performance.now();
    let lastX: number | null = null;
    let speed = 0; // px/s, smoothed
    let angle = REST;
    let spin = 0; // degrees/s
    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.032);
      last = now;
      const x = pointerX.current;
      if (x !== null && lastX !== null && dt > 0) speed += ((x - lastX) / dt - speed) * 0.25;
      else speed *= 0.8;
      lastX = x;
      ({ angle, spin } = swingStep(angle, spin, swingTarget(REST, speed), dt)); // a spring: it overshoots and wobbles back
      node.style.rotate = `${angle.toFixed(2)}deg`;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [pointerX]);

  return (
    <div ref={el} style={{ width, rotate: `${REST}deg` }} className="fx-lift opacity-95 shadow-xl [&>div]:shadow-xl">
      {children}
    </div>
  );
}
