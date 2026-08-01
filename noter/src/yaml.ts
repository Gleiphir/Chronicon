import YAML from "yaml";
import type { MediaRecord, StackRecord } from "./types.js";

export function serializeRecord(record: MediaRecord | StackRecord): string {
  const keys = "kind" in record
    ? ["id", "kind", "sha1", "sha256", "byte_size", "mime", "original_filename", "taken_at", "taken_at_local", "width", "height", "camera", "gps", "phash", "duration_ms", "codec", "fps", "motion", "siblings", "source", "first_seen_at"]
    : ["id", "title", "created_at", "cover", "members"];
  const ordered = Object.fromEntries(keys.filter((key) => record[key as keyof typeof record] !== undefined).map((key) => [key, record[key as keyof typeof record]]));
  const text = YAML.stringify(ordered, { aliasDuplicateObjects: false, lineWidth: 0 });
  return text.replace(/^(taken_at_local):\s*([^"'\r\n][^\r\n]*)$/m, (_line, key: string, value: string) => `${key}: ${JSON.stringify(value.trim())}`);
}
