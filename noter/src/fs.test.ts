import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { atomicCreate, atomicWrite, atomicWriteIfUnchanged } from "./fs.js";

const roots: string[] = [];
afterEach(async () => Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))));

describe("atomic filesystem writes", () => {
  it("writes and replaces complete files", async () => {
    const root = await mkdtemp(join(tmpdir(), "noter-fs-"));
    roots.push(root);
    const path = join(root, "nested", "record.yaml");
    await atomicWrite(path, "first\n");
    await atomicWrite(path, "second\n");
    expect(await readFile(path, "utf8")).toBe("second\n");
  });

  it("never overwrites an atomically created record", async () => {
    const root = await mkdtemp(join(tmpdir(), "noter-create-"));
    roots.push(root);
    const path = join(root, "record.yaml");
    await atomicCreate(path, "first\n");
    await expect(atomicCreate(path, "second\n")).rejects.toMatchObject({ code: "EEXIST" });
    expect(await readFile(path, "utf8")).toBe("first\n");
  });

  it("refuses to replace content changed since it was read", async () => {
    const root = await mkdtemp(join(tmpdir(), "noter-conflict-"));
    roots.push(root);
    const path = join(root, "record.yaml");
    await atomicWrite(path, "current\n");
    await expect(atomicWriteIfUnchanged(path, "stale\n", "replacement\n")).rejects.toMatchObject({ code: "ECONFLICT" });
    expect(await readFile(path, "utf8")).toBe("current\n");
  });
});
