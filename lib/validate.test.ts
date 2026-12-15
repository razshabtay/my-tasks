import { describe, expect, it } from "vitest";
import { safeMime, sanitizeAttachment } from "./validate";

const base = { id: "a1", task_id: "n1", size: 10, created_at: 1, updated_at: 2, deleted: false };

describe("attachments of notes", () => {
  it("keeps photo types and common document types, and turns anything else into plain bytes", () => {
    expect(safeMime("image/jpeg")).toBe("image/jpeg");
    expect(safeMime("application/pdf")).toBe("application/pdf");
    expect(safeMime("text/html")).toBe("application/octet-stream");
    expect(safeMime("image/svg+xml")).toBe("application/octet-stream");
    expect(safeMime("")).toBe("application/octet-stream");
  });

  it("cleans the file name and leaves it out when an older app sends none", () => {
    expect(sanitizeAttachment({ ...base, mime: "application/pdf", name: ' דו"ח/..\\x.pdf ' })?.name).toBe("דוח..x.pdf");
    expect(sanitizeAttachment({ ...base, mime: "image/png" })).not.toHaveProperty("name");
  });
});
