import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import YAML from "yaml";
import { loadConfig } from "./config.js";

const roots: string[] = [];
afterEach(async () => Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))));

async function writeConfig(root: string, paths: { vault: string; cache: string; state: string; source: string }): Promise<string> {
  const path = join(root, "config.yaml");
  await writeFile(path, YAML.stringify({
    version: 1,
    paths: { vault: paths.vault, cache: paths.cache, state: paths.state },
    web: { url_prefix: "http://noter.internal", listen: "127.0.0.1:8080", poll_interval_seconds: 60 },
    scan: { sources: [paths.source], extensions: ["jpg"], derived: { small_max_edge: 512, large_max_edge: 2048, quality: 82 } },
  }));
  return path;
}

describe("configuration boundaries", () => {
  it("loads disjoint source and writable paths", async () => {
    const root = await mkdtemp(join(tmpdir(), "noter-config-"));
    roots.push(root);
    const source = join(root, "originals");
    await mkdir(source);
    const path = await writeConfig(root, { source, vault: join(root, "vault"), cache: join(root, "cache"), state: join(root, "state") });
    await expect(loadConfig(path)).resolves.toMatchObject({ version: 1 });
  });

  it("rejects a symlink alias that places vault inside originals", async () => {
    const root = await mkdtemp(join(tmpdir(), "noter-config-link-"));
    roots.push(root);
    const source = join(root, "originals");
    const alias = join(root, "alias");
    await mkdir(source);
    await symlink(source, alias, process.platform === "win32" ? "junction" : "dir");
    const path = await writeConfig(root, { source, vault: join(alias, "vault"), cache: join(root, "cache"), state: join(root, "state") });
    await expect(loadConfig(path)).rejects.toThrow("vault resolves inside a scan source");
  });
});
