import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import sharp from "sharp";
import type { Config } from "./config.js";
import { derivedPath, generateDerived } from "./derived.js";
import type { MediaRecord } from "./types.js";

const roots: string[] = [];
afterEach(async () => Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))));

describe("derived media", () => {
  it("reuses paired still pixels for a video-side derivative", async () => {
    const root = await mkdtemp(join(tmpdir(), "noter-derived-"));
    roots.push(root);
    const still = join(root, "still.jpg");
    await sharp({ create: { width: 32, height: 16, channels: 3, background: "#335577" } }).jpeg().toFile(still);
    const config: Config = {
      version: 1,
      paths: { vault: join(root, "vault"), cache: join(root, "cache"), state: join(root, "state") },
      web: { url_prefix: "http://noter.internal", listen: "127.0.0.1:8080", poll_interval_seconds: 60 },
      scan: { sources: [root], extensions: ["jpg", "mov"], derived: { small_max_edge: 512, large_max_edge: 2048, quality: 82 } },
    };
    const record: MediaRecord = {
      id: "m_1234567890abcdef",
      kind: "video",
      sha1: "1234567890abcdef1234567890abcdef12345678",
      sha256: "a".repeat(64),
      byte_size: 1,
      mime: "video/quicktime",
      original_filename: "live.mov",
      motion: { container: "paired", still_media: "m_abcdef1234567890" },
      source: "local_scan",
      first_seen_at: "2026-07-31T00:00:00+00:00",
    };
    await generateDerived(config, record, still, [512]);
    const output = await readFile(derivedPath(config, record.id, 512));
    expect((await sharp(output).metadata()).format).toBe("webp");
  });
});
