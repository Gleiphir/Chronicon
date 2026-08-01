import { describe, expect, it } from "vitest";
import { parseMetadata } from "./metadata.js";

describe("Exif metadata mapping", () => {
  it("keeps unknown timezone capture times local", () => {
    const metadata = parseMetadata({
      "EXIF:DateTimeOriginal": "2024:05:01 14:23:11",
      "File:MIMEType": "image/jpeg",
    }, "/originals/a.jpg", 100);
    expect(metadata.takenAt).toBeUndefined();
    expect(metadata.takenAtLocal).toBe("2024-05-01T14:23:11");
  });

  it("uses only a recorded OffsetTimeOriginal", () => {
    const metadata = parseMetadata({
      "EXIF:DateTimeOriginal": "2024:05:01 14:23:11",
      "EXIF:OffsetTimeOriginal": "+09:00",
      "File:MIMEType": "image/jpeg",
    }, "/originals/a.jpg", 100);
    expect(metadata.takenAt).toBe("2024-05-01T14:23:11+09:00");
    expect(metadata.takenAtLocal).toBeUndefined();
  });

  it("maps MicroVideoOffset to one embedded motion media", () => {
    const metadata = parseMetadata({
      "File:MIMEType": "image/jpeg",
      "XMP-GCamera:MicroVideoOffset": 1200,
      "XMP-GCamera:MicroVideoPresentationTimestampUs": 1_500_000,
    }, "/originals/motion.jpg", 5000);
    expect(metadata.kind).toBe("motion_photo");
    expect(metadata.motion).toEqual({ container: "embedded", video_offset: 3800, video_length: 1200, key_frame_ms: 1500 });
  });

  it("maps structured Container Directory lengths and padding", () => {
    const metadata = parseMetadata({
      "File:MIMEType": "image/jpeg",
      "File:Directory": "/originals",
      "XMP-Container:Directory": [
        { "Container:Semantic": "Primary", "Container:Mime": "image/jpeg" },
        { "Container:Semantic": "MotionPhoto", "Container:Mime": "video/mp4", "Container:Length": 1200, "Container:Padding": 20 },
      ],
    }, "/originals/motion.jpg", 5000);
    expect(metadata.motion).toEqual({ container: "embedded", video_offset: 3780, video_length: 1200 });
  });

  it("recognizes Apple pair identifiers without inventing the relationship", () => {
    const still = parseMetadata({ "File:MIMEType": "image/heic", "QuickTime:ContentIdentifier": "PAIR-1" }, "/originals/a.heic", 100);
    const video = parseMetadata({ "File:MIMEType": "video/quicktime", "QuickTime:ContentIdentifier": "PAIR-1" }, "/originals/a.mov", 100);
    expect(still.contentIdentifier).toBe("PAIR-1");
    expect(still.kind).toBe("image");
    expect(video.kind).toBe("video");
  });

  it("omits zero and impossible EXIF dates", () => {
    expect(parseMetadata({ "EXIF:DateTimeOriginal": "0000:00:00 00:00:00" }, "/originals/a.jpg", 1).takenAtLocal).toBeUndefined();
    expect(parseMetadata({ "EXIF:DateTimeOriginal": "2024:02:31 12:00:00" }, "/originals/a.jpg", 1).takenAtLocal).toBeUndefined();
  });
});
