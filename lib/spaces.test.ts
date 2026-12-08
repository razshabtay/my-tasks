import { describe, expect, it } from "vitest";
import { DEFAULT_SPACES, SPACE_COLORS, recolorUpdates } from "./spaces";

const sp = (id: string, color: string, deleted = false) => ({ id, color, deleted });

describe("SPACE_COLORS / DEFAULT_SPACES", () => {
  it("has no repeated colour, and every default space uses one of them", () => {
    expect(new Set(SPACE_COLORS).size).toBe(SPACE_COLORS.length);
    for (const d of DEFAULT_SPACES) expect(SPACE_COLORS).toContain(d.color);
  });
  it("the default spaces are all different from each other", () => {
    expect(new Set(DEFAULT_SPACES.map((d) => d.color)).size).toBe(DEFAULT_SPACES.length);
  });
});

describe("recolorUpdates (the old palette becomes the gemstones palette)", () => {
  const old = [sp("a", "#7c3aed"), sp("b", "#4f46e5"), sp("c", "#ea580c"), sp("d", "#db2777"), sp("e", "#475569")];
  it("gives each old colour its new one", () => {
    expect(recolorUpdates(old)).toEqual([
      { id: "a", color: "#7a3fa8" },
      { id: "b", color: "#3f7fe0" },
      { id: "c", color: "#0b9a82" },
      { id: "d", color: "#ee5560" },
      { id: "e", color: "#a0720a" },
    ]);
  });
  it("matches whatever the letter case of the stored colour", () => {
    expect(recolorUpdates([sp("a", "#7C3AED")])).toEqual([{ id: "a", color: "#7a3fa8" }]);
  });
  it("leaves colours of the new palette and any other colour alone", () => {
    expect(recolorUpdates([sp("a", "#7a3fa8"), sp("b", "#3f7fe0"), sp("c", "#123456")])).toEqual([]);
  });
  it("skips deleted spaces", () => {
    expect(recolorUpdates([sp("a", "#7c3aed", true)])).toEqual([]);
  });
  it("settles: after the updates are applied nothing is left to do", () => {
    const applied = old.map((s) => ({ ...s, color: recolorUpdates([s])[0]?.color ?? s.color }));
    expect(recolorUpdates(applied)).toEqual([]);
  });
  it("no new colour is itself an old colour (so it can never chain)", () => {
    const next = recolorUpdates(old).map((u) => u.color);
    expect(recolorUpdates(next.map((c, i) => sp(String(i), c)))).toEqual([]);
  });
});
