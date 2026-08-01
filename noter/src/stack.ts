import { access } from "node:fs/promises";
import { join } from "node:path";
import type { Config } from "./config.js";
import { atomicCreate } from "./fs.js";
import { randomRecordId } from "./ids.js";
import { utcTimestamp } from "./time.js";
import { MEDIA_ID_PATTERN, type StackRecord } from "./types.js";
import { serializeRecord } from "./yaml.js";
import { z } from "zod";

export interface CreateStackInput {
  title?: string;
  cover: string;
  members: string[];
}

export class StackValidationError extends Error {}

const createStackSchema = z.object({
  title: z.string().optional(),
  cover: z.string(),
  members: z.array(z.string()),
}).strict();

async function mediaExists(config: Config, id: string): Promise<boolean> {
  try {
    await access(join(config.paths.vault, "media", id.slice(2, 4), `${id}.yaml`));
    return true;
  } catch {
    return false;
  }
}

export async function createStack(config: Config, input: CreateStackInput): Promise<StackRecord> {
  const parsed = createStackSchema.safeParse(input);
  if (!parsed.success) throw new StackValidationError(`Invalid stack input: ${parsed.error.issues.map((issue) => issue.message).join("; ")}`);
  const value = parsed.data;
  if (value.members.length < 2) throw new StackValidationError("A stack requires at least two members");
  if (new Set(value.members).size !== value.members.length) throw new StackValidationError("Stack members must be distinct");
  if (!value.members.includes(value.cover)) throw new StackValidationError("Stack cover must be one of its members");
  if (value.members.some((id) => !MEDIA_ID_PATTERN.test(id))) throw new StackValidationError("Stack members must be valid media IDs");
  const missing = (await Promise.all(value.members.map(async (id) => [id, await mediaExists(config, id)] as const)))
    .filter(([, exists]) => !exists)
    .map(([id]) => id);
  if (missing.length > 0) throw new StackValidationError(`Stack members do not exist: ${missing.join(", ")}`);

  for (let attempt = 0; attempt < 1024; attempt += 1) {
    const record: StackRecord = {
      id: randomRecordId("s"),
      title: value.title ?? "",
      created_at: utcTimestamp(),
      cover: value.cover,
      members: value.members,
    };
    const path = join(config.paths.vault, "stacks", `${record.id}.yaml`);
    try {
      await atomicCreate(path, serializeRecord(record));
      return record;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  throw new Error("Unable to allocate a unique stack ID after 1024 attempts");
}
