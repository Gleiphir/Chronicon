import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Config } from "./config.js";
import { createStack } from "./stack.js";

const roots: string[] = [];
afterEach(async () => Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))));

async function fixture(): Promise<Config> {
  const root = await mkdtemp(join(tmpdir(), "noter-stack-"));
  roots.push(root);
  const vault = join(root, "vault");
  const ids = ["m_1111111111111111", "m_2222222222222222"];
  for (const id of ids) {
    const directory = join(vault, "media", id.slice(2, 4));
    await mkdir(directory, { recursive: true });
    await import("node:fs/promises").then(({ writeFile }) => writeFile(join(directory, `${id}.yaml`), `id: ${id}\n`));
  }
  return {
    version: 1,
    paths: { vault, cache: join(root, "cache"), state: join(root, "state") },
    web: { url_prefix: "http://noter.internal", listen: "127.0.0.1:8080", poll_interval_seconds: 60 },
    scan: { sources: [join(root, "originals")], extensions: ["jpg"], derived: { small_max_edge: 512, large_max_edge: 2048, quality: 82 } },
  };
}

describe("stack creation", () => {
  it("creates canonical YAML with ordered distinct members", async () => {
    const config = await fixture();
    const members = ["m_2222222222222222", "m_1111111111111111"];
    const record = await createStack(config, { title: "", cover: members[0]!, members });
    const text = await readFile(join(config.paths.vault, "stacks", `${record.id}.yaml`), "utf8");
    expect(text).toContain(`cover: ${members[0]}`);
    expect(text.indexOf(members[0]!)).toBeLessThan(text.lastIndexOf(members[1]!));
  });

  it("rejects duplicates and missing media", async () => {
    const config = await fixture();
    await expect(createStack(config, { cover: "m_1111111111111111", members: ["m_1111111111111111", "m_1111111111111111"] })).rejects.toThrow("distinct");
    await expect(createStack(config, { cover: "m_1111111111111111", members: ["m_1111111111111111", "m_3333333333333333"] })).rejects.toThrow("do not exist");
  });

  it("rejects malformed runtime input from HTTP or JSON", async () => {
    const config = await fixture();
    await expect(createStack(config, {
      title: { nested: true },
      cover: "m_1111111111111111",
      members: ["m_1111111111111111", "m_2222222222222222"],
    } as unknown as Parameters<typeof createStack>[1])).rejects.toThrow("Invalid stack input");
  });
});
