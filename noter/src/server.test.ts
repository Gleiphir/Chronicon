import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import sharp from "sharp";
import type { Config } from "./config.js";
import { derivedPath } from "./derived.js";
import { buildServer } from "./server.js";

const roots: string[] = [];
afterEach(async () => Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))));

async function fixture(): Promise<Config> {
  const root = await mkdtemp(join(tmpdir(), "noter-server-"));
  roots.push(root);
  const config: Config = {
    version: 1,
    paths: { vault: join(root, "vault"), cache: join(root, "cache"), state: join(root, "state") },
    web: { url_prefix: "http://noter.internal", listen: "127.0.0.1:8080", poll_interval_seconds: 60 },
    scan: { sources: [join(root, "originals")], extensions: ["jpg"], derived: { small_max_edge: 512, large_max_edge: 2048, quality: 82 } },
  };
  const id = "m_1a2b3c4d5e6f7890";
  await mkdir(join(config.paths.vault, "media", "1a"), { recursive: true });
  await writeFile(join(config.paths.vault, "media", "1a", `${id}.yaml`), [
    `id: ${id}`,
    "kind: image",
    "sha1: 1a2b3c4d5e6f7890abcdef1234567890abcdef12",
    "sha256: 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
    "byte_size: 1",
    "mime: image/jpeg",
    "original_filename: a.jpg",
    "width: 2",
    "height: 1",
    "source: local_scan",
    "first_seen_at: 2026-07-31T00:00:00+00:00",
    "",
  ].join("\n"));
  const output = derivedPath(config, id, 512);
  await mkdir(join(config.paths.cache, "derived", "1a"), { recursive: true });
  await sharp({ create: { width: 2, height: 1, channels: 3, background: "#b24d32" } }).webp().toFile(output);
  return config;
}

describe("HTTP server", () => {
  it("lists media and serves immutable derived images", async () => {
    const config = await fixture();
    const app = await buildServer(config, { serveWeb: false, logger: false });
    const list = await app.inject({ method: "GET", url: "/api/media" });
    expect(list.statusCode).toBe(200);
    expect(list.json().items[0].id).toBe("m_1a2b3c4d5e6f7890");
    const image = await app.inject({ method: "GET", url: "/media/m_1a2b3c4d5e6f7890" });
    expect(image.statusCode).toBe(200);
    expect(image.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
    await app.close();
  });

  it("rejects invalid IDs and size values", async () => {
    const config = await fixture();
    const app = await buildServer(config, { serveWeb: false, logger: false });
    expect((await app.inject({ method: "GET", url: "/media/not-an-id" })).statusCode).toBe(400);
    expect((await app.inject({ method: "GET", url: "/media/m_1a2b3c4d5e6f7890?size=bad" })).statusCode).toBe(400);
    await app.close();
  });

  it("rejects cross-origin write requests", async () => {
    const config = await fixture();
    const app = await buildServer(config, { serveWeb: false, logger: false });
    const response = await app.inject({ method: "POST", url: "/api/scans", headers: { origin: "https://evil.example" } });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe("ORIGIN_FORBIDDEN");
    await app.close();
  });
});
