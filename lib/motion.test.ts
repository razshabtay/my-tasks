import { describe, expect, it } from "vitest";
import { confettiPieces, countValue, easeOutCubic, staggerDelay, swingStep, swingTarget } from "./motion";

describe("staggerDelay", () => {
  it("steps by 30ms and stops growing after the tenth card", () => {
    expect(staggerDelay(0)).toBe(0);
    expect(staggerDelay(3)).toBe(90);
    expect(staggerDelay(9)).toBe(270);
    expect(staggerDelay(50)).toBe(270);
  });
});

describe("easeOutCubic", () => {
  it("starts at 0, ends at 1 and is fast at the start", () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.5);
  });
});

describe("countValue", () => {
  it("runs from the old number to the new one, in whole numbers", () => {
    expect(countValue(0, 10, 0)).toBe(0);
    expect(countValue(0, 10, 1)).toBe(10);
    expect(countValue(10, 0, 1)).toBe(0);
    const mid = countValue(0, 10, 0.4);
    expect(Number.isInteger(mid)).toBe(true);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(10);
  });
  it("never goes outside the two numbers", () => {
    for (let i = 0; i <= 20; i++) {
      const v = countValue(3, 12, i / 20);
      expect(v).toBeGreaterThanOrEqual(3);
      expect(v).toBeLessThanOrEqual(12);
    }
  });
});

describe("confettiPieces", () => {
  it("makes the asked number of pieces with sensible sizes and delays", () => {
    const pieces = confettiPieces(10, 120, () => 0.5);
    expect(pieces).toHaveLength(10);
    for (const p of pieces) {
      expect(p.delay).toBeGreaterThanOrEqual(0);
      expect(p.delay).toBeLessThanOrEqual(120);
      expect(p.size).toBeGreaterThan(0);
    }
  });
  it("is the same every time for the same random source", () => {
    const seq = () => {
      let n = 0;
      return () => ((n = (n * 7 + 3) % 11) + 0.5) / 11.5;
    };
    expect(confettiPieces(6, 100, seq())).toEqual(confettiPieces(6, 100, seq()));
  });
  it("throws pieces outwards: most land away from the start", () => {
    const pieces = confettiPieces(20, 100);
    expect(pieces.filter((p) => Math.hypot(p.dx, p.dy) > 20).length).toBeGreaterThan(10);
  });
});

describe("the held card's swing", () => {
  it("leans with the hand, but never more than the limit", () => {
    expect(swingTarget(1.5, 0)).toBe(1.5);
    expect(swingTarget(1.5, 450)).toBeGreaterThan(1.5);
    expect(swingTarget(1.5, -450)).toBeLessThan(1.5);
    expect(swingTarget(1.5, 100000)).toBe(1.5 + 14);
    expect(swingTarget(1.5, -100000)).toBe(1.5 - 14);
  });
  it("swings past the target, then settles on it", () => {
    let s = { angle: 0, spin: 0 };
    let peak = 0;
    for (let i = 0; i < 60 * 3; i++) {
      s = swingStep(s.angle, s.spin, 10, 1 / 60);
      peak = Math.max(peak, s.angle);
    }
    expect(peak).toBeGreaterThan(10.5);
    expect(Math.abs(s.angle - 10)).toBeLessThan(0.05);
    expect(Math.abs(s.spin)).toBeLessThan(0.5);
  });
});
