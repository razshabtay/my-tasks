import { describe, expect, it } from "vitest";
import { createEdgeStepper } from "./edgeStep";

// first step after 600 ms at the edge; any further step only after the board has been STILL for 1500 ms
const make = () => createEdgeStepper(600, 1500);

describe("createEdgeStepper (a card held at the side of a one-day-per-screen board)", () => {
  it("does nothing while the card is away from the edges", () => {
    const s = make();
    for (let t = 0; t <= 5000; t += 100) expect(s.update(0, false, t)).toBe(0);
  });

  it("steps once, after the first hold, in the direction of the edge", () => {
    const s = make();
    expect(s.update(-1, false, 0)).toBe(0); // arrives
    expect(s.update(-1, false, 599)).toBe(0);
    expect(s.update(-1, false, 600)).toBe(-1);
    const r = make();
    r.update(1, false, 0);
    expect(r.update(1, false, 600)).toBe(1);
  });

  it("does not step again until the board has come to rest and the longer hold has passed", () => {
    const s = make();
    s.update(-1, false, 0);
    expect(s.update(-1, false, 600)).toBe(-1); // stepped, the board starts to glide
    // gliding for 450 ms: the wait does not count
    for (let t = 650; t <= 1050; t += 50) expect(s.update(-1, true, t)).toBe(0);
    // the last moment it moved was 1050: nothing for 1500 ms after that ...
    expect(s.update(-1, false, 1100)).toBe(0);
    expect(s.update(-1, false, 1050 + 1499)).toBe(0);
    // ... then the next day
    expect(s.update(-1, false, 1050 + 1500)).toBe(-1);
  });

  it("never runs away: held for 6 seconds it gives only a few steps, each at least 1.5 s after the board stopped", () => {
    const s = make();
    let steps = 0;
    let movingUntil = 0;
    for (let t = 0; t <= 6000; t += 16) {
      const moving = t < movingUntil;
      if (s.update(-1, moving, t) !== 0) {
        steps++;
        movingUntil = t + 450; // the smooth scroll of one day
      }
    }
    expect(steps).toBe(3); // at 0.6 s, then every 1.5 s after the 0.45 s glide: ~2.55 s, ~4.5 s
  });

  it("moving the card away from the edge stops everything, and coming back starts the first hold again", () => {
    const s = make();
    s.update(-1, false, 0);
    expect(s.update(-1, false, 600)).toBe(-1);
    expect(s.update(0, false, 700)).toBe(0); // out of the zone: stands on the day it reached
    expect(s.update(-1, false, 800)).toBe(0); // back in: a fresh hold
    expect(s.update(-1, false, 1399)).toBe(0);
    expect(s.update(-1, false, 1400)).toBe(-1);
  });

  it("switching to the other edge is a fresh hold too", () => {
    const s = make();
    s.update(-1, false, 0);
    expect(s.update(1, false, 500)).toBe(0);
    expect(s.update(1, false, 1099)).toBe(0);
    expect(s.update(1, false, 1100)).toBe(1);
  });
});
