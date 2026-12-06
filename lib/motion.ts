/**
 * The playful motion: the little calculations (tested) and the few things that need to be drawn from code
 * (confetti, the card that squeezes away). Everything else is plain CSS in app/globals.css (the `fx-*` classes).
 * Nothing here runs for people whose device asks for reduced motion.
 */

/** how long a ticked task plays its little show before the data changes */
export const CHECK_MS = 420;

export function reduceMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** cards come in one after another: 30ms apart, and from the tenth on they all share the last delay */
export function staggerDelay(index: number): number {
  return Math.min(Math.max(index, 0), 9) * 30;
}

export function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

/** the number shown `t` (0..1) of the way from `from` to `to`: fast at first, then settling, always whole */
export function countValue(from: number, to: number, t: number): number {
  const k = easeOutCubic(Math.min(Math.max(t, 0), 1));
  return Math.round(from + (to - from) * k);
}

export interface Piece {
  /** where it flies to, in px, from where it started */
  dx: number;
  dy: number;
  rot: number;
  size: number;
  /** ms before it leaves */
  delay: number;
  /** a thin bar instead of a dot */
  bar: boolean;
}

/** `count` confetti pieces thrown in every direction (a little more upwards), at most `spread` px away */
export function confettiPieces(count: number, spread: number, rand: () => number = Math.random): Piece[] {
  return Array.from({ length: count }, () => {
    const angle = rand() * Math.PI * 2;
    const dist = spread * (0.45 + rand() * 0.55);
    return {
      dx: Math.cos(angle) * dist,
      dy: Math.sin(angle) * dist - spread * 0.25,
      rot: (rand() - 0.5) * 720,
      size: 5 + rand() * 5,
      delay: rand() * 120,
      bar: rand() > 0.55,
    };
  });
}

const PARTY = ["#ef4444", "#f59e0b", "#10b981", "#3b82f6", "#8b5cf6", "#ec4899"];

/** one fixed layer above everything (not clickable) that the confetti is drawn on */
function layer(): HTMLElement {
  let el = document.getElementById("fx-layer");
  if (!el) {
    el = document.createElement("div");
    el.id = "fx-layer";
    el.setAttribute("aria-hidden", "true");
    Object.assign(el.style, { position: "fixed", inset: "0", pointerEvents: "none", zIndex: "90", overflow: "hidden" });
    document.body.appendChild(el);
  }
  return el;
}

function fly(host: HTMLElement, x: number, y: number, color: string, p: Piece, gravity: number, ms: number) {
  const s = document.createElement("span");
  const w = p.bar ? p.size * 0.5 : p.size;
  const h = p.bar ? p.size * 1.6 : p.size;
  s.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px;margin:${-h / 2}px 0 0 ${-w / 2}px;border-radius:${p.bar ? 2 : 999}px;background:${color};will-change:transform,opacity`;
  host.appendChild(s);
  const done = () => s.remove();
  const a = s.animate(
    [
      { transform: "translate(0,0) rotate(0deg) scale(.3)", opacity: 1, easing: "cubic-bezier(.1,.7,.3,1)" },
      { transform: `translate(${p.dx}px,${p.dy}px) rotate(${p.rot * 0.6}deg) scale(1)`, opacity: 1, offset: 0.5, easing: "cubic-bezier(.4,0,.9,.6)" },
      { transform: `translate(${p.dx * 1.15}px,${p.dy + gravity}px) rotate(${p.rot}deg) scale(.8)`, opacity: 0 },
    ],
    { duration: ms, delay: p.delay, fill: "backwards" },
  );
  a.onfinish = done;
  a.oncancel = done;
}

/** a small pop of confetti in one colour, thrown from the point (x, y) on the screen */
export function burst(x: number, y: number, color: string, count = 9): void {
  if (reduceMotion()) return;
  const host = layer();
  for (const p of confettiPieces(count, 46)) fly(host, x, y, color, p, 36, 650);
}

/** the big one: confetti of every colour from three points, for when the day is cleared */
export function celebrate(): void {
  if (reduceMotion()) return;
  const host = layer();
  const w = window.innerWidth;
  const h = window.innerHeight;
  const spread = Math.min(w, 560) * 0.5;
  const sources: Array<[number, number]> = [
    [w * 0.3, h * 0.55],
    [w * 0.7, h * 0.55],
    [w * 0.5, h * 0.4],
  ];
  sources.forEach(([x, y], i) => {
    confettiPieces(12, spread).forEach((p, j) => fly(host, x, y, PARTY[(i * 5 + j) % PARTY.length], p, 220, 1400));
  });
}

/**
 * The card squeezes away: it puffs up a hair, shrinks and fades, and (when given) the slot it sits in closes
 * up so the cards below glide into the gap. Returns a function that undoes it all.
 */
export function collapseCard(card: HTMLElement, slot: HTMLElement | null, ms: number): () => void {
  const easing = "cubic-bezier(.4,0,.2,1)";
  const anims: Animation[] = [
    card.animate(
      [
        { transform: "scale(1)", opacity: 1 },
        { transform: "scale(1.06)", opacity: 1, offset: 0.2 },
        { transform: "scale(.55)", opacity: 0 },
      ],
      { duration: ms, easing, fill: "forwards" },
    ),
  ];
  const overflow = slot?.style.overflow ?? "";
  if (slot) {
    const height = `${slot.offsetHeight}px`;
    const marginTop = getComputedStyle(slot).marginTop;
    slot.style.overflow = "hidden";
    anims.push(
      slot.animate(
        [
          { height, marginTop, opacity: 1 },
          { height, marginTop, opacity: 1, offset: 0.35 },
          { height: "0px", marginTop: "0px", opacity: 0 },
        ],
        { duration: ms, easing, fill: "forwards" },
      ),
    );
  }
  return () => {
    anims.forEach((a) => a.cancel());
    if (slot) slot.style.overflow = overflow;
  };
}

/** the angle the held card leans to: its resting angle plus a lean with the hand's sideways speed (px/s), never more than `max` degrees */
export function swingTarget(rest: number, speed: number, max = 14): number {
  return rest + Math.max(-max, Math.min(max, speed / 90));
}

/** one step of the jelly: a spring pulls `angle` towards `target`, so it overshoots and wobbles back (degrees, degrees per second, seconds) */
export function swingStep(angle: number, spin: number, target: number, dt: number): { angle: number; spin: number } {
  const nextSpin = spin + ((target - angle) * 220 - spin * 13) * dt;
  return { angle: angle + nextSpin * dt, spin: nextSpin };
}
