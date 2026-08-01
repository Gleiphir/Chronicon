import { access, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import sharp from "sharp";
import type { Config } from "./config.js";
import { patchMechanicalRelationsText, scan } from "./scan.js";
import type { MediaRecord } from "./types.js";

const roots: string[] = [];
afterEach(async () => Promise.all(roots.splice(0).map(async (root) => {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      await rm(root, { recursive: true, force: true, maxRetries: 2, retryDelay: 20 });
      return;
    } catch (error) {
      if (attempt === 4) throw error;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }
})));

async function fixture(validImage = false): Promise<{ config: Config; original: string }> {
  const root = await mkdtemp(join(tmpdir(), "noter-scan-"));
  roots.push(root);
  const originals = join(root, "originals");
  await mkdir(originals);
  const original = join(originals, "损坏.jpg");
  if (validImage) await sharp({ create: { width: 8, height: 4, channels: 3, background: "#995533" } }).jpeg().toFile(original);
  else await writeFile(original, "not really a jpeg\n");
  return {
    config: {
      version: 1,
      paths: { vault: join(root, "vault"), cache: join(root, "cache"), state: join(root, "state") },
      web: { url_prefix: "http://noter.internal", listen: "127.0.0.1:8080", poll_interval_seconds: 60 },
      scan: { sources: [originals], extensions: ["jpg"], derived: { small_max_edge: 512, large_max_edge: 2048, quality: 82 } },
    },
    original,
  };
}

describe("scan", () => {
  it("preserves unknown fields and comments when adding mechanical relations", () => {
    const current = {
      id: "m_1a2b3c4d5e6f7890", kind: "image", sha1: "1a2b3c4d5e6f7890abcdef1234567890abcdef12",
      sha256: "a".repeat(64), byte_size: 1, mime: "image/jpeg", original_filename: "a.jpg",
      source: "local_scan", first_seen_at: "2026-07-31T00:00:00+00:00",
    } satisfies MediaRecord;
    const original = `id: ${current.id}\nkind: image # keep comment\nfuture_field: keep-me\nsource: local_scan\nfirst_seen_at: ${current.first_seen_at}\n`;
    const updated = patchMechanicalRelationsText(original, current, {
      ...current,
      kind: "motion_photo",
      motion: { container: "paired", video_media: "m_2222222222222222" },
    });
    expect(updated).toContain("kind: motion_photo # keep comment");
    expect(updated).toContain("future_field: keep-me");
    expect(updated).toContain("motion:\n  container: paired");
  });

  it("makes no writes in dry-run mode and leaves originals untouched", async () => {
    const { config, original } = await fixture();
    const before = { bytes: await readFile(original), mtime: (await stat(original)).mtimeMs };
    const report = await scan(config, { dryRun: true });
    expect(report.summary.discovered).toBe(1);
    await expect(access(config.paths.vault)).rejects.toMatchObject({ code: "ENOENT" });
    await expect(access(config.paths.cache)).rejects.toMatchObject({ code: "ENOENT" });
    expect(await readFile(original)).toEqual(before.bytes);
    expect((await stat(original)).mtimeMs).toBe(before.mtime);
  });

  it("writes a minimum record and versioned schema when metadata fails", async () => {
    const { config } = await fixture();
    const report = await scan(config);
    expect(report.summary.added).toBe(1);
    const id = report.added[0]!;
    expect(await readFile(join(config.paths.vault, "SCHEMA.md"), "utf8")).toContain("版本: 2.1");
    expect(await readFile(join(config.paths.vault, "media", id.slice(2, 4), `${id}.yaml`), "utf8")).toContain(`id: ${id}`);
  });

  it("performs no vault or cache file writes on an unchanged second scan", async () => {
    const { config } = await fixture(true);
    await scan(config);
    const watched = [
      join(config.paths.vault, "SCHEMA.md"),
      join(config.paths.cache, "hashes.db"),
      ...(await readdir(config.paths.cache, { recursive: true })).map(String).filter((entry) => /\.(?:webp|jpg)$/.test(entry)).map((entry) => join(config.paths.cache, entry)),
    ];
    const before = new Map(await Promise.all(watched.map(async (path) => [path, (await stat(path)).mtimeMs] as const)));
    const report = await scan(config);
    expect(report.summary.added).toBe(0);
    for (const [path, mtime] of before) expect((await stat(path)).mtimeMs).toBe(mtime);
  });

  it("never overwrites an existing record it cannot validate", async () => {
    const { config, original } = await fixture();
    const sha1 = createHash("sha1").update(await readFile(original)).digest("hex");
    const id = `m_${sha1.slice(0, 16)}`;
    const target = join(config.paths.vault, "media", id.slice(2, 4), `${id}.yaml`);
    await mkdir(join(config.paths.vault, "media", id.slice(2, 4)), { recursive: true });
    await writeFile(target, "not: [valid YAML\n");
    const report = await scan(config);
    expect(report.issues).toContainEqual(expect.objectContaining({ code: "INVALID_EXISTING", subject: id }));
    expect(await readFile(target, "utf8")).toBe("not: [valid YAML\n");
  });
});
