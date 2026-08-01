import { describe, expect, it } from "vitest";
import { serializeRecord } from "./yaml.js";

describe("canonical YAML", () => {
  it("quotes taken_at_local and keeps canonical media key order", () => {
    const text = serializeRecord({
      id: "m_1a2b3c4d5e6f7890",
      kind: "image",
      sha1: "1a2b3c4d5e6f7890abcdef1234567890abcdef12",
      sha256: "a".repeat(64),
      byte_size: 1,
      mime: "image/jpeg",
      original_filename: "a.jpg",
      taken_at_local: "2024-05-01T14:23:11",
      source: "local_scan",
      first_seen_at: "2026-07-31T00:00:00+00:00",
    });
    expect(text).toContain('taken_at_local: "2024-05-01T14:23:11"');
    expect(text.indexOf("id:")).toBeLessThan(text.indexOf("kind:"));
    expect(text.indexOf("taken_at_local:")).toBeLessThan(text.indexOf("source:"));
  });
});
