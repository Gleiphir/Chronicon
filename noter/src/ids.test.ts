import { describe, expect, it } from "vitest";
import { mediaId, randomRecordId } from "./ids.js";
import { utcDateId, utcTimestamp } from "./time.js";

describe("identity", () => {
  it("derives a fixed media ID from SHA-1", () => {
    expect(mediaId("1a2b3c4d5e6f7890abcdef1234567890abcdef12")).toBe("m_1a2b3c4d5e6f7890");
  });

  it("uses UTC for allocated record IDs", () => {
    const id = randomRecordId("s", new Date("2026-08-01T00:30:00+09:00"));
    expect(id).toMatch(/^s_260731_[0-9a-hjkmnp-tv-z]{6}$/);
  });

  it("writes an explicit UTC offset", () => {
    const date = new Date("2026-07-31T15:30:00Z");
    expect(utcDateId(date)).toBe("260731");
    expect(utcTimestamp(date)).toBe("2026-07-31T15:30:00.000+00:00");
  });
});
