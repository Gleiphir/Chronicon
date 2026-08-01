import { createReadStream } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { access, opendir, readFile, stat } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import { lookup } from "mime-types";
import YAML from "yaml";
import { Cache, type FileObservation, type Hashes } from "./cache.js";
import type { Config } from "./config.js";
import { generateDerived, derivedPath } from "./derived.js";
import { atomicCreate, atomicWriteIfUnchanged } from "./fs.js";
import { mediaId } from "./ids.js";
import { applyMetadata, extractMetadata, type Metadata } from "./metadata.js";
import { utcTimestamp } from "./time.js";
import { MEDIA_ID_PATTERN, type Issue, type MediaKind, type MediaRecord } from "./types.js";
import { serializeRecord } from "./yaml.js";

export interface ScanProgress {
  phase: "discover" | "hash" | "metadata" | "write" | "derived" | "done";
  completed: number;
  total: number;
  path?: string;
}

export interface ScanReport {
  command: "scan";
  scan_id: string;
  started_at: string;
  finished_at: string;
  dry_run: boolean;
  summary: { discovered: number; added: number; existing: number; duplicates: number; failed: number; warnings: number };
  added: string[];
  issues: Issue[];
}

interface Candidate {
  path: string;
  hashes: Hashes;
  observation: FileObservation;
  id: string;
  metadata?: Metadata;
  record: MediaRecord;
  existing: boolean;
}

async function discover(root: string, extensions: Set<string>, output: string[], issues: Issue[]): Promise<void> {
  try {
    const directory = await opendir(root);
    for await (const entry of directory) {
      const path = join(root, entry.name);
      if (entry.isDirectory()) await discover(path, extensions, output, issues);
      else if (entry.isFile() && extensions.has(extname(entry.name).slice(1).toLowerCase())) output.push(resolve(path));
    }
  } catch (error) {
    issues.push({ level: "error", code: "FILE", path: root, message: `Cannot scan directory: ${(error as Error).message}` });
  }
}

async function observation(path: string): Promise<FileObservation> {
  const information = await stat(path, { bigint: true });
  return {
    path,
    size: Number(information.size),
    mtimeNs: information.mtimeNs.toString(),
    inode: information.ino.toString(),
  };
}

async function hashFile(path: string): Promise<Hashes> {
  const sha1 = createHash("sha1");
  const sha256 = createHash("sha256");
  for await (const chunk of createReadStream(path, { flags: "r" })) {
    sha1.update(chunk as Buffer);
    sha256.update(chunk as Buffer);
  }
  return { sha1: sha1.digest("hex"), sha256: sha256.digest("hex") };
}

async function existingRecords(config: Config, issues: Issue[]): Promise<{ records: Map<string, MediaRecord>; blocked: Set<string> }> {
  const records = new Map<string, MediaRecord>();
  const blocked = new Set<string>();
  const root = join(config.paths.vault, "media");
  try {
    const pending = [root];
    while (pending.length > 0) {
      const directoryPath = pending.pop()!;
      const files = await opendir(directoryPath);
      for await (const file of files) {
        const path = join(directoryPath, file.name);
        if (file.isDirectory()) {
          pending.push(path);
          continue;
        }
        if (!file.isFile() || extname(file.name) !== ".yaml") continue;
        try {
          const record = YAML.parse(await readFile(path, "utf8")) as MediaRecord;
          const valid = record
            && MEDIA_ID_PATTERN.test(record.id)
            && /^[0-9a-f]{40}$/.test(record.sha1)
            && record.id === mediaId(record.sha1)
            && Number.isSafeInteger(record.byte_size)
            && record.byte_size >= 0
            && ["image", "video", "motion_photo"].includes(record.kind);
          if (!valid) {
            if (typeof record?.id === "string") blocked.add(record.id);
            if (/^[0-9a-f]{40}$/.test(record?.sha1 ?? "")) blocked.add(mediaId(record.sha1));
            issues.push({ level: "error", code: "INVALID_EXISTING", path, message: "Existing media identity fields are invalid" });
            continue;
          }
          if (records.has(record.id)) {
            records.delete(record.id);
            blocked.add(record.id);
            issues.push({ level: "error", code: "INVALID_EXISTING", subject: record.id, path, message: "Duplicate existing media ID" });
            continue;
          }
          if (!blocked.has(record.id)) records.set(record.id, record);
        } catch (error) {
          issues.push({ level: "error", code: "INVALID_EXISTING", path, message: `Cannot parse existing media record: ${(error as Error).message}` });
        }
      }
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  return { records, blocked };
}

function fallbackKind(path: string): MediaKind {
  return String(lookup(path) || "").startsWith("video/") ? "video" : "image";
}

function pairMotionPhotos(candidates: Candidate[]): void {
  const groups = new Map<string, Candidate[]>();
  for (const candidate of candidates) {
    const identifier = candidate.metadata?.contentIdentifier;
    if (identifier) groups.set(identifier, [...(groups.get(identifier) ?? []), candidate]);
  }
  for (const [identifier, group] of groups) {
    const still = group.find((item) => item.record.kind !== "video");
    const video = group.find((item) => item.record.kind === "video");
    if (!still || !video) continue;
    still.record.kind = "motion_photo";
    still.record.motion = { container: "paired", video_media: video.id, content_identifier: identifier };
    video.record.motion = { container: "paired", still_media: still.id, content_identifier: identifier };
  }
}

function pairSiblings(candidates: Candidate[]): void {
  const groups = new Map<string, Candidate[]>();
  for (const candidate of candidates) {
    const metadata = candidate.metadata;
    if (!metadata?.dateTimeOriginal || !metadata.camera?.make || !metadata.camera.model || metadata.contentIdentifier || metadata.motion) continue;
    const stem = basename(candidate.path, extname(candidate.path)).toLocaleLowerCase();
    const directory = dirname(candidate.path).toLocaleLowerCase();
    const key = [directory, stem, metadata.dateTimeOriginal, metadata.camera.make ?? "", metadata.camera.model ?? ""].join("\0");
    groups.set(key, [...(groups.get(key) ?? []), candidate]);
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    for (const candidate of group) candidate.record.siblings = group.filter((other) => other.id !== candidate.id).map((other) => other.id).sort();
  }
}

async function installSchema(config: Config): Promise<void> {
  const destination = join(config.paths.vault, "SCHEMA.md");
  try {
    await access(destination);
    return;
  } catch {
    const templatePath = new URL("../schema/SCHEMA-2.1.md", import.meta.url);
    const template = await readFile(templatePath, "utf8");
    try {
      await atomicCreate(destination, template.replaceAll("{{URL_PREFIX}}", config.web.url_prefix));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
}

function insertTopLevel(text: string, key: string, value: unknown, before: string[]): string {
  const snippet = YAML.stringify({ [key]: value }, { lineWidth: 0 });
  const pattern = new RegExp(`^(?:${before.join("|")}):`, "m");
  const match = pattern.exec(text);
  if (match?.index !== undefined) return `${text.slice(0, match.index)}${snippet}${text.slice(match.index)}`;
  return `${text.trimEnd()}\n${snippet}`;
}

export function patchMechanicalRelationsText(original: string, current: MediaRecord, discovered: MediaRecord): string {
  let updated = original;
  if (discovered.kind === "motion_photo" && current.kind !== "motion_photo") {
    updated = updated.replace(/^kind:\s*[^#\r\n]*?(\s*(?:#.*)?)$/m, (_line, suffix: string) => `kind: motion_photo${suffix}`);
  }
  if (!current.motion && discovered.motion) updated = insertTopLevel(updated, "motion", discovered.motion, ["siblings", "source", "first_seen_at"]);
  if (!current.siblings && discovered.siblings) updated = insertTopLevel(updated, "siblings", discovered.siblings, ["source", "first_seen_at"]);
  return updated;
}

async function addMechanicalRelations(config: Config, candidate: Candidate, previous: MediaRecord): Promise<MediaRecord> {
  const path = join(config.paths.vault, "media", candidate.id.slice(2, 4), `${candidate.id}.yaml`);
  const original = await readFile(path, "utf8");
  const current = YAML.parse(original) as MediaRecord;
  if (current.id !== previous.id || current.sha1 !== previous.sha1 || current.byte_size !== previous.byte_size) {
    throw new Error(`Media record changed while scanning: ${candidate.id}`);
  }
  const updated = patchMechanicalRelationsText(original, current, candidate.record);
  if (updated !== original) await atomicWriteIfUnchanged(path, original, updated);
  return {
    ...current,
    ...(candidate.record.kind === "motion_photo" ? { kind: "motion_photo" as const } : {}),
    ...(!current.motion && candidate.record.motion ? { motion: candidate.record.motion } : {}),
    ...(!current.siblings && candidate.record.siblings ? { siblings: candidate.record.siblings } : {}),
  };
}

async function appendCollision(config: Config, row: string): Promise<void> {
  const path = join(config.paths.vault, "collisions.csv");
  let current = "media_id,sha1_existing,sha1_incoming,incoming_path,detected_at\n";
  try {
    current = await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const signature = row.split(",").slice(0, 3).join(",");
  if (!current.split("\n").some((line) => line.startsWith(`${signature},`))) {
    const updated = `${current.trimEnd()}\n${row}\n`;
    try {
      await atomicWriteIfUnchanged(path, current, updated);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") await atomicCreate(path, updated);
      else throw error;
    }
  }
}

function csv(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

export async function scan(
  config: Config,
  options: { dryRun?: boolean; onProgress?: (progress: ScanProgress) => void } = {},
): Promise<ScanReport> {
  const startedAt = utcTimestamp();
  const scanId = randomUUID();
  const paths: string[] = [];
  const issues: Issue[] = [];
  const extensions = new Set(config.scan.extensions.map((extension) => extension.toLowerCase()));
  for (const source of config.scan.sources) await discover(source, extensions, paths, issues);
  paths.sort((left, right) => left.localeCompare(right));
  options.onProgress?.({ phase: "discover", completed: paths.length, total: paths.length });

  const existingIndex = await existingRecords(config, issues);
  const existing = existingIndex.records;
  const cache = options.dryRun ? undefined : await Cache.open(config.paths.cache);
  const candidates: Candidate[] = [];
  let existingCount = 0;
  let duplicateCount = 0;
  let failedCount = issues.filter((issue) => issue.level === "error").length;

  try {
    for (const [index, path] of paths.entries()) {
      options.onProgress?.({ phase: "hash", completed: index, total: paths.length, path });
      try {
        const observed = await observation(path);
        const hashes = cache?.getHashes(observed) ?? await hashFile(path);
        if (cache && !cache.getHashes(observed)) cache.putHashes(observed, hashes);
        const id = mediaId(hashes.sha1);
        if (existingIndex.blocked.has(id)) {
          issues.push({ level: "error", code: "INVALID_EXISTING", subject: id, path, message: "Existing conflicting records must be repaired before scanning this media" });
          failedCount += 1;
          continue;
        }
        const previous = existing.get(id);
        const targetPath = join(config.paths.vault, "media", id.slice(2, 4), `${id}.yaml`);
        if (!previous) {
          try {
            await access(targetPath);
            issues.push({ level: "error", code: "INVALID_EXISTING", subject: id, path: targetPath, message: "Target media record exists but could not be validated; scan will not overwrite it" });
            failedCount += 1;
            continue;
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
          }
        }
        if (previous && previous.sha1 !== hashes.sha1) {
          const row = [id, previous.sha1, hashes.sha1, path, utcTimestamp()].map(csv).join(",");
          if (!options.dryRun) await appendCollision(config, row);
          issues.push({ level: "error", code: "COLLISION", subject: id, path, message: "Media ID prefix collision" });
          failedCount += 1;
          continue;
        }
        cache?.putSource(id, path);
        if (candidates.some((candidate) => candidate.id === id)) {
          duplicateCount += 1;
          continue;
        }
        let metadata: Metadata | undefined;
        try {
          options.onProgress?.({ phase: "metadata", completed: index, total: paths.length, path });
          metadata = await extractMetadata(path, observed.size);
        } catch (error) {
          issues.push({ level: "warning", code: "METADATA", subject: id, path, message: (error as Error).message });
        }
        const base: MediaRecord = {
          id,
          kind: fallbackKind(path),
          sha1: hashes.sha1,
          sha256: hashes.sha256,
          byte_size: observed.size,
          mime: String(lookup(path) || "application/octet-stream"),
          original_filename: basename(path),
          source: "local_scan",
          first_seen_at: utcTimestamp(),
        };
        candidates.push({ path, hashes, observation: observed, id, ...(metadata ? { metadata } : {}), record: metadata ? applyMetadata(base, metadata) : base, existing: Boolean(previous) });
        if (previous) existingCount += 1;
      } catch (error) {
        failedCount += 1;
        issues.push({ level: "error", code: "FILE", path, message: (error as Error).message });
      }
    }

    pairMotionPhotos(candidates);
    pairSiblings(candidates);
    const added: string[] = [];
    for (const [index, candidate] of candidates.entries()) {
      const previous = existing.get(candidate.id);
      let record = previous ?? candidate.record;
      if (previous && (
        !previous.motion && candidate.record.motion
        || !previous.siblings && candidate.record.siblings
        || previous.kind !== "motion_photo" && candidate.record.kind === "motion_photo"
      )) {
        record = options.dryRun ? candidate.record : await addMechanicalRelations(config, candidate, previous);
      }
      if (!candidate.existing) {
        if (options.dryRun) added.push(candidate.id);
        else {
          options.onProgress?.({ phase: "write", completed: index, total: candidates.length, path: candidate.path });
          const recordPath = join(config.paths.vault, "media", candidate.id.slice(2, 4), `${candidate.id}.yaml`);
          try {
            await atomicCreate(recordPath, serializeRecord(record));
            added.push(candidate.id);
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
            const concurrent = YAML.parse(await readFile(recordPath, "utf8")) as MediaRecord;
            if (concurrent.sha1 !== record.sha1) throw new Error(`Concurrent media record conflict: ${candidate.id}`);
            existingCount += 1;
          }
        }
      }
      if (!options.dryRun) {
        const missing: Array<512 | 2048> = [];
        for (const size of [512, 2048] as const) {
          try { await access(derivedPath(config, record.id, size)); } catch { missing.push(size); }
        }
        if (missing.length > 0) {
          try {
            options.onProgress?.({ phase: "derived", completed: index, total: candidates.length, path: candidate.path });
            const stillId = record.motion?.container === "paired" && typeof record.motion.still_media === "string" ? record.motion.still_media : undefined;
            const sourcePath = stillId ? candidates.find((item) => item.id === stillId)?.path ?? cache?.source(stillId) : candidate.path;
            if (!sourcePath) throw new Error("Paired still source is unavailable");
            await generateDerived(config, record, sourcePath, missing);
          } catch (error) {
            issues.push({ level: "warning", code: "DERIVED", subject: record.id, path: candidate.path, message: (error as Error).message });
          }
        }
      }
    }
    if (!options.dryRun) await installSchema(config);
    options.onProgress?.({ phase: "done", completed: paths.length, total: paths.length });
    return {
      command: "scan",
      scan_id: scanId,
      started_at: startedAt,
      finished_at: utcTimestamp(),
      dry_run: Boolean(options.dryRun),
      summary: {
        discovered: paths.length,
        added: added.length,
        existing: existingCount,
        duplicates: duplicateCount,
        failed: failedCount,
        warnings: issues.filter((issue) => issue.level === "warning").length,
      },
      added,
      issues,
    };
  } finally {
    cache?.close();
  }
}
