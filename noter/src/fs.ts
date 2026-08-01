import { constants } from "node:fs";
import { link, mkdir, open, readFile, rename, rm, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";

async function syncDirectory(path: string): Promise<void> {
  const directory = await open(path, constants.O_RDONLY);
  try {
    await directory.sync();
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (process.platform !== "win32" || (code !== "EPERM" && code !== "EINVAL" && code !== "EBADF")) throw error;
  } finally {
    await directory.close();
  }
}

export async function atomicWrite(path: string, content: string | Buffer): Promise<void> {
  const parent = dirname(path);
  await mkdir(parent, { recursive: true });
  const temporary = join(parent, `.${randomUUID()}.tmp`);
  const handle = await open(temporary, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY, 0o644);
  try {
    await handle.writeFile(content);
    await handle.sync();
  } finally {
    await handle.close();
  }
  try {
    await rename(temporary, path);
    await syncDirectory(parent);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

export async function atomicCreate(path: string, content: string | Buffer): Promise<void> {
  const parent = dirname(path);
  await mkdir(parent, { recursive: true });
  const temporary = join(parent, `.${randomUUID()}.tmp`);
  const handle = await open(temporary, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY, 0o644);
  try {
    await handle.writeFile(content);
    await handle.sync();
  } finally {
    await handle.close();
  }
  try {
    await link(temporary, path);
    await unlink(temporary);
    await syncDirectory(parent);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

export async function atomicWriteIfUnchanged(path: string, expected: string | Buffer, content: string | Buffer): Promise<void> {
  const current = await readFile(path);
  const expectedBytes = Buffer.isBuffer(expected) ? expected : Buffer.from(expected);
  if (!current.equals(expectedBytes)) {
    const error = new Error(`Refusing to overwrite concurrently changed file: ${path}`) as NodeJS.ErrnoException;
    error.code = "ECONFLICT";
    throw error;
  }
  await atomicWrite(path, content);
}

export async function atomicMoveNoReplace(from: string, to: string): Promise<void> {
  await mkdir(dirname(to), { recursive: true });
  try {
    await link(from, to);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "EEXIST") throw error;
    if (!new Set(["EXDEV", "EPERM", "ENOTSUP", "EOPNOTSUPP"]).has(code ?? "")) throw error;
    await atomicCreate(to, await readFile(from));
  }
  await unlink(from);
  await syncDirectory(dirname(from));
  if (dirname(to) !== dirname(from)) await syncDirectory(dirname(to));
}
