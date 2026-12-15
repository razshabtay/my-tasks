import { describe, expect, it } from "vitest";
import { parseHash } from "./hooks";

describe("parseHash", () => {
  it("knows the dashboard, the thoughts page and a space", () => {
    expect(parseHash("")).toEqual({ name: "dashboard" });
    expect(parseHash("#/")).toEqual({ name: "dashboard" });
    expect(parseHash("#/thoughts")).toEqual({ name: "thoughts" });
    expect(parseHash("#/s/abc%20d")).toEqual({ name: "space", id: "abc d" });
  });
});
