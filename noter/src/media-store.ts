import { opendir, readFile } from "node:fs/promises";
import { join } from "node:path";
import YAML from "yaml";
import type { Config } from "./config.js";
import type { MediaRecord } from "./types.js";

export async function loadMedia(config: Config): Promise<MediaRecord[]> {
  const records: MediaRecord[] = [];
  try {
    const shards = await opendir(join(config.paths.vault, "media"));
    for await (const shard of shards) {
      if (!shard.isDirectory()) continue;
      const files = await opendir(join(config.paths.vault, "media", shard.name));
      for await (const file of files) {
        if (!file.isFile() || !file.name.endsWith(".yaml")) continue;
        try {
          records.push(YAML.parse(await readFile(join(config.paths.vault, "media", shard.name, file.name), "utf8")) as MediaRecord);
        } catch {
          // pn check owns diagnostics for malformed records.
        }
      }
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  return records.sort((left, right) => {
    const leftTime = left.taken_at_local ?? left.taken_at ?? "";
    const rightTime = right.taken_at_local ?? right.taken_at ?? "";
    return rightTime.localeCompare(leftTime) || left.id.localeCompare(right.id);
  });
}
