import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { check } from "./check.js";
import type { Config } from "./config.js";

const N1 = "n_260731_012345";
const N2 = "n_260731_012346";
const M1 = "m_1a2b3c4d5e6f7890";
const M2 = "m_2b3c4d5e6f7890a1";
const S1 = "s_260731_012345";
const A1 = "a_260731_012345";
const T1 = "2026-07-31T00:00:00+00:00";
const T2 = "2026-07-31T01:00:00+00:00";
const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

function note(id = N1, front = `id: ${id}\ntitle: Test\ncreated_at: ${T1}`, body = `<!-- entry e_001 ${T1} -->\n\nText\n`): string {
  return `---\n${front}\n---\n\n${body}`;
}

function media(id = M1, sha1 = "1a2b3c4d5e6f7890abcdef1234567890abcdef12", extra = ""): string {
  return [
    `id: ${id}`,
    "kind: image",
    `sha1: ${sha1}`,
    `sha256: ${"a".repeat(64)}`,
    "byte_size: 1",
    "mime: image/jpeg",
    "original_filename: image.jpg",
    extra,
    "source: local_scan",
    `first_seen_at: ${T1}`,
    "",
  ].filter((line) => line !== "").join("\n") + "\n";
}

function stack(body = `id: ${S1}\ntitle: Stack\ncreated_at: ${T1}\ncover: ${M1}\nmembers:\n  - ${M1}\n  - ${M2}\n`): string {
  return body;
}

interface VaultFixture { config: Config; root: string; vault: string }

async function vault(files: Record<string, string | Buffer | null>): Promise<VaultFixture> {
  const root = await mkdtemp(join(tmpdir(), "noter-check-rules-"));
  roots.push(root);
  const vaultPath = join(root, "vault");
  const contents: Record<string, string | Buffer | null> = { "SCHEMA.md": "# Schema\n", ...files };
  await mkdir(vaultPath, { recursive: true });
  for (const [relative, content] of Object.entries(contents)) {
    if (content === null) continue;
    const path = join(vaultPath, ...relative.split("/"));
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
  }
  return {
    root,
    vault: vaultPath,
    config: {
      version: 1,
      paths: { vault: vaultPath, cache: join(root, "cache"), state: join(root, "state") },
      web: { url_prefix: "http://noter.internal", listen: "127.0.0.1:8080", poll_interval_seconds: 60 },
      scan: { sources: [join(root, "originals")], extensions: ["jpg"], derived: { small_max_edge: 512, large_max_edge: 2048, quality: 82 } },
    },
  };
}

type RuleCase = {
  code: string;
  path: string;
  files: Record<string, string | Buffer | null>;
  level?: "error" | "warning";
};

const ruleCases: RuleCase[] = [
  { code: "E001", path: "notes/wrong.md", files: { "notes/wrong.md": note() } },
  { code: "E002", path: "media/ff/wrong.yaml", files: { "media/ff/wrong.yaml": media() } },
  { code: "E003", path: "stacks/wrong.yaml", files: { "stacks/wrong.yaml": stack() } },
  { code: "E004", path: `notes/${N2}.md`, files: { [`notes/${N1}.md`]: note(), [`notes/${N2}.md`]: note() } },
  { code: "E005", path: "stacks/bad.yaml", files: { "stacks/bad.yaml": stack("id: bad\ntitle: Bad\ncreated_at: 2026-07-31T00:00:00+00:00\ncover: x\nmembers: [x, y]\n") } },
  { code: "E006", path: "SCHEMA.md", files: { "SCHEMA.md": null } },
  { code: "E010", path: `notes/${N1}.md`, files: { [`notes/${N1}.md`]: "No front matter\n" } },
  { code: "E011", path: `notes/${N1}.md`, files: { [`notes/${N1}.md`]: note(N1, undefined, "Text before any entry\n") } },
  { code: "E012", path: `notes/${N1}.md`, files: { [`notes/${N1}.md`]: note(N1, undefined, `<!-- entry e_002 ${T1} -->\n`) } },
  { code: "E013", path: `notes/${N1}.md`, files: { [`notes/${N1}.md`]: note(N1, undefined, `<!-- entry e_001 ${T2} -->\n<!-- entry e_002 ${T1} -->\n`) } },
  { code: "E014", path: `notes/${N1}.md`, files: { [`notes/${N1}.md`]: note(N1, `id: ${N1}\ntitle: Test\ncreated_at: ${T2}`) } },
  { code: "E015", path: `notes/${N1}.md`, files: { [`notes/${N1}.md`]: note(N1, `id: ${N1}\ntitle: Test\ncreated_at: 2026-07-31T00:00:00`, "<!-- entry e_001 2026-07-31T00:00:00 -->\n") } },
  { code: "E020", path: `notes/${N1}.md`, files: { [`notes/${N1}.md`]: note(N1, undefined, `<!-- entry e_001 ${T1} -->\n\nnote:${N2}\n`) } },
  { code: "E021", path: `notes/${N1}.md`, files: { [`notes/${N1}.md`]: note(N1, undefined, `<!-- entry e_001 ${T1} -->\n\nmedia:${M1}\n`) } },
  { code: "E022", path: `notes/${N1}.md`, files: { [`notes/${N1}.md`]: note(N1, undefined, `<!-- entry e_001 ${T1} -->\n\n![not-an-id](/media/${M1})\n`) } },
  { code: "E023", path: `notes/${N1}.md`, files: { [`notes/${N1}.md`]: note(N1, undefined, `<!-- entry e_001 ${T1} -->\n\n![${M1}](/media/${M2})\n`), [`media/1a/${M1}.yaml`]: media() } },
  { code: "E025", path: `notes/${N1}.md`, files: { [`notes/${N1}.md`]: note(N1, `id: ${N1}\ntitle: Test\ncreated_at: ${T1}\nsubject: media:${M1}`) } },
  { code: "E030", path: `stacks/${S1}.yaml`, files: { [`stacks/${S1}.yaml`]: stack(`id: ${S1}\ntitle: Stack\ncreated_at: ${T1}\ncover: ${M1}\nmembers: [${M2}, m_3c4d5e6f7890a1b2]\n`) } },
  { code: "E031", path: `stacks/${S1}.yaml`, files: { [`stacks/${S1}.yaml`]: stack() } },
  { code: "E040", path: `media/1a/${M1}.yaml`, files: { [`media/1a/${M1}.yaml`]: media(M1, "NOT-A-SHA1") } },
  { code: "E041", path: `media/1a/${M1}.yaml`, files: { [`media/1a/${M1}.yaml`]: media(M1, "ffffffffffffffffffffffffffffffffffffffff") } },
  { code: "E042", path: `media/1a/${M1}.yaml`, files: { [`media/1a/${M1}.yaml`]: media(M1, undefined, `taken_at: ${T1}\ntaken_at_local: 2026-07-31T00:00:00`) } },
  { code: "E060", path: "SCHEMA.md", files: { "SCHEMA.md": Buffer.from([0xef, 0xbb, 0xbf, 0x23, 0x20, 0x53, 0x0a]) } },
  { code: "E061", path: "SCHEMA.md", files: { "SCHEMA.md": "# Schema\r\n" } },
  { code: "W024", level: "warning", path: `notes/${N1}.md`, files: { [`notes/${N1}.md`]: note(N1, undefined, `<!-- entry e_001 ${T1} -->\n\n![${M1}](/media/${M1})\n`), [`media/1a/${M1}.yaml`]: media() } },
  { code: "W062", level: "warning", path: `notes/${N1}.md`, files: { [`notes/${N1}.md`]: note(N1, `title: Test\nid: ${N1}\ncreated_at: ${T1}`) } },
];

describe("documented check rules", () => {
  it.each(ruleCases)("reports $code", async ({ code, files, level = "error", path }) => {
    const { config } = await vault(files);
    const report = await check(config);

    expect(report.issues).toContainEqual(expect.objectContaining({ code, level, path }));
  });

  it.each([
    ["taken_at without an offset", `taken_at: 2026-07-31T00:00:00`],
    ["taken_at_local with an offset", `taken_at_local: ${T1}`],
  ])("reports E015 for %s", async (_name, field) => {
    const { config } = await vault({ [`media/1a/${M1}.yaml`]: media(M1, undefined, field) });
    const report = await check(config);

    expect(report.issues).toContainEqual(expect.objectContaining({ code: "E015", subject: M1 }));
  });

  it.each([
    ["media", `media/1a/${M1}.yaml`, `sha1: 1a2b3c4d5e6f7890abcdef1234567890abcdef12\nid: ${M1}\nkind: image\n`],
    ["stack", `stacks/${S1}.yaml`, `title: Stack\nid: ${S1}\ncreated_at: ${T1}\ncover: ${M1}\nmembers: [${M1}, ${M2}]\n`],
  ])("reports W062 for unordered %s keys", async (_name, path, contents) => {
    const { config } = await vault({ [path]: contents });
    const report = await check(config);

    expect(report.issues).toContainEqual(expect.objectContaining({ code: "W062", level: "warning", path }));
  });

  it("accepts a compliant, interconnected vault", async () => {
    const album = `id: ${A1}\ntitle: Album\ncreated_at: ${T1}\nmembers:\n  - type: media\n    id: ${M1}\n  - type: stack\n    id: ${S1}\n`;
    const linkedBody = `<!-- entry e_001 ${T1} -->\n\nnote:${N2} media:${M1} stack:${S1} album:${A1}\n![${M1}](/media/${M1})\n`;
    const fixture = await vault({
      [`notes/${N1}.md`]: note(N1, `id: ${N1}\ntitle: Linked\ncreated_at: ${T1}\nsubject: media:${M1}`, linkedBody),
      [`notes/${N2}.md`]: note(N2),
      [`media/1a/${M1}.yaml`]: media(),
      [`media/2b/${M2}.yaml`]: media(M2, "2b3c4d5e6f7890a1bcdef1234567890abcdef123"),
      [`stacks/${S1}.yaml`]: stack(),
      [`albums/${A1}.yaml`]: album,
    });
    const derived = join(fixture.config.paths.cache, "derived", "1a", `${M1}-512.webp`);
    await mkdir(dirname(derived), { recursive: true });
    await writeFile(derived, "derived");

    const report = await check(fixture.config);

    expect(report.issues).toEqual([]);
    expect(report.summary).toMatchObject({ notes: 2, media: 2, stacks: 1, albums: 1, errors: 0, warnings: 0 });
  });
});
