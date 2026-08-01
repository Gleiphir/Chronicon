import { access, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Config } from "./config.js";
import { check } from "./check.js";

const roots: string[] = [];
afterEach(async () => Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))));

async function fixture(): Promise<{ config: Config; notePath: string }> {
  const root = await mkdtemp(join(tmpdir(), "noter-check-"));
  roots.push(root);
  const vault = join(root, "vault");
  await mkdir(join(vault, "notes"), { recursive: true });
  await mkdir(join(vault, "media", "1a"), { recursive: true });
  await writeFile(join(vault, "SCHEMA.md"), "# schema\n");
  await writeFile(join(vault, "media", "1a", "m_1a2b3c4d5e6f7890.yaml"), [
    "id: m_1a2b3c4d5e6f7890",
    "kind: image",
    "sha1: 1a2b3c4d5e6f7890abcdef1234567890abcdef12",
    "sha256: 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
    "byte_size: 1",
    "mime: image/jpeg",
    "original_filename: a.jpg",
    "source: local_scan",
    "first_seen_at: 2026-07-31T00:00:00+00:00",
    "",
  ].join("\n"));
  const notePath = join(vault, "notes", "n_260731_012345.md");
  await writeFile(notePath, [
    "---",
    "id: n_260731_012345",
    "title: test",
    "created_at: 2026-07-31T00:00:00+00:00",
    "---",
    "",
    "<!-- entry e_001 2026-07-31T00:00:00+00:00 -->",
    "",
    "text",
    "",
  ].join("\n"));
  return {
    config: {
      version: 1,
      paths: { vault, cache: join(root, "cache"), state: join(root, "state") },
      web: { url_prefix: "http://noter.internal", listen: "127.0.0.1:8080", poll_interval_seconds: 60 },
      scan: { sources: [join(root, "originals")], extensions: ["jpg"], derived: { small_max_edge: 512, large_max_edge: 2048, quality: 82 } },
    },
    notePath,
  };
}

describe("vault check", () => {
  it("does not modify a compliant vault with --fix", async () => {
    const { config, notePath } = await fixture();
    const before = await readFile(notePath);
    const report = await check(config, { fix: true });
    expect(report.summary.errors).toBe(0);
    expect(report.summary.fixed).toBe(0);
    expect(await readFile(notePath)).toEqual(before);
  });

  it("reports filename, entry, timestamp, and hash violations", async () => {
    const { config, notePath } = await fixture();
    await writeFile(notePath, "---\nid: n_260731_012345\ntitle: bad\ncreated_at: 2026-07-31T01:00:00+00:00\n---\n\n<!-- entry e_002 2026-07-31T00:00:00+00:00 -->\n");
    const report = await check(config);
    expect(report.issues.map((issue) => issue.code)).toEqual(expect.arrayContaining(["E012", "E014"]));
  });

  it("revalidates after whitelisted repairs", async () => {
    const { config, notePath } = await fixture();
    await writeFile(notePath, "---\nid: n_260731_012345\ncreated_at: 2026-07-31T00:00:00+00:00\n---\r\n\r\n<!-- entry e_004 2026-07-31T00:00:00+00:00 -->\r\n");
    const report = await check(config, { fix: true });
    expect(report.summary.fixed).toBeGreaterThan(0);
    expect(report.summary.errors).toBe(0);
    expect(await readFile(notePath, "utf8")).toContain("title: \"\"");
    expect(await readFile(notePath, "utf8")).toContain("entry e_001");
    expect(await readFile(notePath, "utf8")).not.toContain("\r\n");
  });

  it("reports malformed stack members without crashing", async () => {
    const { config } = await fixture();
    await mkdir(join(config.paths.vault, "stacks"), { recursive: true });
    await writeFile(join(config.paths.vault, "stacks", "s_260731_012345.yaml"), "id: s_260731_012345\ntitle: bad\ncreated_at: 2026-07-31T00:00:00+00:00\ncover: m_1a2b3c4d5e6f7890\nmembers: {}\n");
    const report = await check(config);
    expect(report.issues).toContainEqual(expect.objectContaining({ code: "E031", subject: "s_260731_012345" }));
  });

  it("reports a YAML mapping without an ID", async () => {
    const { config } = await fixture();
    await writeFile(join(config.paths.vault, "media", "1a", "missing.yaml"), "kind: image\nsha1: 1a2b3c4d5e6f7890abcdef1234567890abcdef12\n");
    const report = await check(config);
    expect(report.issues).toContainEqual(expect.objectContaining({ code: "E005", path: "media/1a/missing.yaml" }));
  });

  it("does not recreate an old media path after moving and reordering it", async () => {
    const { config } = await fixture();
    const correct = join(config.paths.vault, "media", "1a", "m_1a2b3c4d5e6f7890.yaml");
    const wrong = join(config.paths.vault, "media", "ff", "wrong.yaml");
    await mkdir(join(config.paths.vault, "media", "ff"), { recursive: true });
    const record = await readFile(correct, "utf8");
    await rename(correct, wrong);
    await writeFile(wrong, record.replace(/^id: ([^\n]+)\nkind: ([^\n]+)\n/, "kind: $2\nid: $1\n"));
    const report = await check(config, { fix: true });
    expect(report.summary.errors).toBe(0);
    await expect(access(wrong)).rejects.toMatchObject({ code: "ENOENT" });
    await expect(access(correct)).resolves.toBeUndefined();
  });
});
