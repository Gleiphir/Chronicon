import { access, opendir, readFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import YAML from "yaml";
import type { Config } from "./config.js";
import { derivedPath } from "./derived.js";
import { atomicMoveNoReplace, atomicWriteIfUnchanged } from "./fs.js";
import { utcTimestamp } from "./time.js";
import {
  ALBUM_ID_PATTERN,
  MEDIA_ID_PATTERN,
  NOTE_ID_PATTERN,
  STACK_ID_PATTERN,
  type Issue,
  type MediaRecord,
  type StackRecord,
} from "./types.js";

const ENTRY_PATTERN = /^<!-- entry (e_\d{3}) (\S+) -->$/gm;
const OFFSET_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const LOCAL_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?$/;
const MEDIA_KEYS = ["id", "kind", "sha1", "sha256", "byte_size", "mime", "original_filename", "taken_at", "taken_at_local", "width", "height", "camera", "gps", "phash", "duration_ms", "codec", "fps", "motion", "siblings", "source", "first_seen_at"];
const STACK_KEYS = ["id", "title", "created_at", "cover", "members"];
const NOTE_KEYS = ["id", "title", "created_at", "subject", "tags"];

interface TextFile { absolute: string; relative: string; bytes: Buffer; text?: string }
interface Note { file: TextFile; front: Record<string, unknown>; body: string; source: string }

function validOffsetTimestamp(value: string): boolean {
  return OFFSET_TIMESTAMP.test(value) && Number.isFinite(Date.parse(value));
}

function validLocalTimestamp(value: string): boolean {
  if (!LOCAL_TIMESTAMP.test(value)) return false;
  const [date, time] = value.split("T");
  const parsed = new Date(`${date}T${time}Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().startsWith(`${date}T${time!.slice(0, 8)}`);
}

export interface CheckReport {
  command: "check";
  started_at: string;
  finished_at: string;
  dry_run: boolean;
  summary: { notes: number; media: number; stacks: number; albums: number; errors: number; warnings: number; fixed: number };
  issues: Issue[];
}

async function walk(root: string, prefix = ""): Promise<TextFile[]> {
  const files: TextFile[] = [];
  try {
    const directory = await opendir(join(root, prefix));
    for await (const entry of directory) {
      const child = join(prefix, entry.name);
      if (entry.isDirectory()) files.push(...await walk(root, child));
      else if (entry.isFile()) files.push({ absolute: join(root, child), relative: child.replaceAll("\\", "/"), bytes: await readFile(join(root, child)) });
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  return files;
}

function decode(file: TextFile, issues: Issue[]): string | undefined {
  if (file.bytes[0] === 0xef && file.bytes[1] === 0xbb && file.bytes[2] === 0xbf) {
    issues.push({ level: "error", code: "E060", path: file.relative, message: "UTF-8 BOM is not allowed" });
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(file.bytes);
  } catch {
    issues.push({ level: "error", code: "E060", path: file.relative, message: "File is not valid UTF-8" });
    return undefined;
  }
}

function parseNote(file: TextFile, text: string, issues: Issue[]): Note | undefined {
  const match = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!match) {
    issues.push({ level: "error", code: "E010", path: file.relative, message: "Note has no valid YAML front matter" });
    return undefined;
  }
  try {
    return { file, front: YAML.parse(match[1] ?? "") as Record<string, unknown>, body: match[2] ?? "", source: text };
  } catch (error) {
    issues.push({ level: "error", code: "E010", path: file.relative, message: `Invalid front matter: ${(error as Error).message}` });
    return undefined;
  }
}

function orderedKeys(value: Record<string, unknown>, canonical: string[]): boolean {
  const positions = Object.keys(value).map((key) => canonical.indexOf(key)).filter((position) => position >= 0);
  return positions.every((position, index) => index === 0 || position >= (positions[index - 1] ?? -1));
}

function refs(text: string): Array<{ scheme: string; id: string }> {
  return [...text.matchAll(/\b(note|media|stack|album):((?:n|m|s|a)_[0-9a-z_]+)/g)].map((match) => ({ scheme: match[1] ?? "", id: match[2] ?? "" }));
}

async function moveIfFree(from: string, to: string): Promise<boolean> {
  try {
    await atomicMoveNoReplace(from, to);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw error;
  }
}

function add(issues: Issue[], level: Issue["level"], code: string, path: string, message: string, subject?: string): void {
  issues.push({ level, code, path, message, ...(subject ? { subject } : {}) });
}

function fixedNoteSource(note: Note): string {
  const front = { ...note.front };
  let body = note.body;
  let entries = [...body.matchAll(ENTRY_PATTERN)];
  const firstTimestamp = entries[0]?.[2];
  if (!("title" in front)) front.title = "";
  if (!("created_at" in front) && firstTimestamp) front.created_at = firstTimestamp;
  if (typeof front.created_at === "string" && front.created_at.endsWith("Z")) front.created_at = front.created_at.replace(/Z$/, "+00:00");
  if (entries.length === 0) {
    const timestamp = typeof front.created_at === "string" && OFFSET_TIMESTAMP.test(front.created_at) ? front.created_at : utcTimestamp();
    front.created_at = timestamp;
    body = `\n<!-- entry e_001 ${timestamp} -->\n${body.replace(/^\s*/, "\n")}`;
    entries = [...body.matchAll(ENTRY_PATTERN)];
  } else if (body.slice(0, entries[0]?.index ?? 0).trim() !== "") {
    const timestamp = typeof front.created_at === "string" && OFFSET_TIMESTAMP.test(front.created_at) ? front.created_at : entries[0]![2]!;
    body = `\n<!-- entry e_001 ${timestamp} -->\n\n${body.trimStart()}`;
    entries = [...body.matchAll(ENTRY_PATTERN)];
  }
  body = body.replace(ENTRY_PATTERN, (_line, _id: string, timestamp: string, offset: number) => {
    const preceding = body.slice(0, offset);
    const index = [...preceding.matchAll(ENTRY_PATTERN)].length + 1;
    return `<!-- entry e_${String(index).padStart(3, "0")} ${timestamp.replace(/Z$/, "+00:00")} -->`;
  });
  const repairedEntries = [...body.matchAll(ENTRY_PATTERN)];
  if (repairedEntries[0]) front.created_at = repairedEntries[0][2];
  const order = ["id", "title", "created_at", "subject", "tags"];
  const ordered = Object.fromEntries([...order, ...Object.keys(front).filter((key) => !order.includes(key))]
    .filter((key, index, keys) => keys.indexOf(key) === index && key in front)
    .map((key) => [key, front[key]]));
  return `---\n${YAML.stringify(ordered, { lineWidth: 0 }).trimEnd()}\n---\n${body}`;
}

function noteNeedsFix(note: Note): boolean {
  const entries = [...note.body.matchAll(ENTRY_PATTERN)];
  return !("title" in note.front)
    || !("created_at" in note.front)
    || entries.length === 0
    || !orderedKeys(note.front, NOTE_KEYS)
    || note.body.slice(0, entries[0]?.index ?? 0).trim() !== ""
    || entries.some((entry, index) => entry[1] !== `e_${String(index + 1).padStart(3, "0")}`)
    || Boolean(entries[0] && note.front.created_at !== entries[0][2]);
}

export async function check(config: Config, options: { fix?: boolean; dryRun?: boolean } = {}): Promise<CheckReport> {
  const startedAt = utcTimestamp();
  const issues: Issue[] = [];
  const files = await walk(config.paths.vault);
  let fixed = 0;
  for (const file of files) {
    const decoded = decode(file, issues);
    if (decoded !== undefined) file.text = decoded;
    if (file.text?.includes("\r")) {
      add(issues, "error", "E061", file.relative, "File uses CR or CRLF line endings");
      if (options.fix && !options.dryRun) {
        await atomicWriteIfUnchanged(file.absolute, file.bytes, file.text.replaceAll("\r\n", "\n").replaceAll("\r", "\n"));
        file.text = file.text.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
        fixed += 1;
      }
    }
  }

  const schema = files.find((file) => file.relative === "SCHEMA.md");
  if (!schema?.text?.trim()) add(issues, "error", "E006", "SCHEMA.md", "SCHEMA.md is missing or empty");

  const noteFiles = files.filter((file) => /^notes\/.*\.md$/.test(file.relative) && file.text !== undefined);
  const mediaFiles = files.filter((file) => /^media\/.*\.yaml$/.test(file.relative) && file.text !== undefined);
  const stackFiles = files.filter((file) => /^stacks\/.*\.yaml$/.test(file.relative) && file.text !== undefined);
  const albumFiles = files.filter((file) => /^albums\/.*\.yaml$/.test(file.relative) && file.text !== undefined);
  if (options.fix && !options.dryRun) {
    for (const file of noteFiles) {
      const note = parseNote(file, file.text!, []);
      if (!note || typeof note.front.id !== "string" || !noteNeedsFix(note)) continue;
      const repaired = fixedNoteSource(note);
      if (repaired !== file.text) {
        await atomicWriteIfUnchanged(file.absolute, file.text!, repaired);
        file.text = repaired;
        file.bytes = Buffer.from(repaired);
        fixed += 1;
      }
    }
  }
  const notes = noteFiles.map((file) => parseNote(file, file.text!, issues)).filter((note): note is Note => Boolean(note));
  const media = new Map<string, MediaRecord>();
  const stacks = new Map<string, StackRecord>();
  const albums = new Map<string, Record<string, unknown>>();
  const allIds = new Map<string, string>();

  const register = (id: unknown, file: TextFile): void => {
    if (typeof id !== "string") return;
    const previous = allIds.get(id);
    if (previous) add(issues, "error", "E004", file.relative, `ID is also used by ${previous}`, id);
    else allIds.set(id, file.relative);
  };

  for (const file of [...mediaFiles, ...stackFiles, ...albumFiles]) {
    try {
      const parsed = YAML.parse(file.text!);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        add(issues, "error", "E005", file.relative, "Record must be a YAML mapping");
        continue;
      }
      const record = parsed as Record<string, unknown>;
      const id = record.id;
      register(id, file);
      if (typeof id !== "string") {
        add(issues, "error", "E005", file.relative, "Record must contain a string ID");
        continue;
      }
      if (file.relative.startsWith("media/")) {
        media.set(id, record as unknown as MediaRecord);
        const expected = `media/${id.slice(2, 4)}/${id}.yaml`;
        if (file.relative !== expected) {
          add(issues, "error", "E002", file.relative, `Media record must be at ${expected}`, id);
          if (options.fix && !options.dryRun) {
            const destination = join(config.paths.vault, ...expected.split("/"));
            if (await moveIfFree(file.absolute, destination)) {
              file.absolute = destination;
              file.relative = expected;
              fixed += 1;
            }
          }
        }
        if (!MEDIA_ID_PATTERN.test(id)) add(issues, "error", "E005", file.relative, "Invalid media ID", id);
        if (!["image", "video", "motion_photo"].includes(String(record.kind)) || !Number.isSafeInteger(record.byte_size)) add(issues, "error", "E005", file.relative, "Media record requires a valid kind and integer byte_size", id);
        if (!/^[0-9a-f]{40}$/.test(String(record.sha1 ?? ""))) add(issues, "error", "E040", file.relative, "sha1 must be 40 lowercase hexadecimal characters", id);
        else if (id !== `m_${String(record.sha1).slice(0, 16)}`) add(issues, "error", "E041", file.relative, "Media ID does not match sha1", id);
        if (record.taken_at !== undefined && record.taken_at_local !== undefined) add(issues, "error", "E042", file.relative, "taken_at and taken_at_local are mutually exclusive", id);
        if (typeof record.taken_at === "string" && !validOffsetTimestamp(record.taken_at)) add(issues, "error", "E015", file.relative, "taken_at must be a valid timestamp with an offset", id);
        if (typeof record.taken_at_local === "string" && !validLocalTimestamp(record.taken_at_local)) add(issues, "error", "E015", file.relative, "taken_at_local must be a valid timestamp without an offset", id);
        if (!orderedKeys(record, MEDIA_KEYS)) {
          add(issues, "warning", "W062", file.relative, "Media YAML keys are not in canonical order", id);
          if (options.fix && !options.dryRun) {
            const ordered = Object.fromEntries([...MEDIA_KEYS, ...Object.keys(record).filter((key) => !MEDIA_KEYS.includes(key))]
              .filter((key, index, keys) => keys.indexOf(key) === index && key in record).map((key) => [key, record[key]]));
            await atomicWriteIfUnchanged(file.absolute, file.text!, YAML.stringify(ordered, { lineWidth: 0 }));
            fixed += 1;
          }
        }
      } else if (file.relative.startsWith("stacks/")) {
        stacks.set(id, record as unknown as StackRecord);
        const expectedName = `${id}.yaml`;
        if (file.relative !== `stacks/${expectedName}`) {
          add(issues, "error", "E003", file.relative, `Stack filename must be ${expectedName}`, id);
          if (options.fix && !options.dryRun) {
            const destination = join(config.paths.vault, "stacks", expectedName);
            if (await moveIfFree(file.absolute, destination)) {
              file.absolute = destination;
              file.relative = `stacks/${expectedName}`;
              fixed += 1;
            }
          }
        }
        if (!STACK_ID_PATTERN.test(id)) add(issues, "error", "E005", file.relative, "Invalid stack ID", id);
        if (typeof record.created_at !== "string" || !validOffsetTimestamp(record.created_at)) add(issues, "error", "E015", file.relative, "Stack created_at must include a valid offset", id);
        if (!orderedKeys(record, STACK_KEYS)) {
          add(issues, "warning", "W062", file.relative, "Stack YAML keys are not in canonical order", id);
          if (options.fix && !options.dryRun) {
            const ordered = Object.fromEntries([...STACK_KEYS, ...Object.keys(record).filter((key) => !STACK_KEYS.includes(key))]
              .filter((key, index, keys) => keys.indexOf(key) === index && key in record).map((key) => [key, record[key]]));
            await atomicWriteIfUnchanged(file.absolute, file.text!, YAML.stringify(ordered, { lineWidth: 0 }));
            fixed += 1;
          }
        }
      } else if (file.relative.startsWith("albums/")) {
        albums.set(id, record);
        if (!ALBUM_ID_PATTERN.test(id)) add(issues, "error", "E005", file.relative, "Invalid album ID", id);
        if (typeof record.created_at !== "string" || !validOffsetTimestamp(record.created_at)) add(issues, "error", "E015", file.relative, "Album created_at must include a valid offset", id);
      }
    } catch (error) {
      add(issues, "error", "E005", file.relative, `Invalid YAML: ${(error as Error).message}`);
    }
  }

  for (const note of notes) {
    const id = note.front.id;
    register(id, note.file);
    if (typeof id !== "string" || !NOTE_ID_PATTERN.test(id)) add(issues, "error", "E005", note.file.relative, "Invalid or missing note ID");
    else if (basename(note.file.relative, ".md") !== id) {
      add(issues, "error", "E001", note.file.relative, `Note filename must be ${id}.md`, id);
      if (options.fix && !options.dryRun) {
        const destination = join(config.paths.vault, "notes", `${id}.md`);
        if (await moveIfFree(note.file.absolute, destination)) {
          note.file.absolute = destination;
          note.file.relative = `notes/${id}.md`;
          fixed += 1;
        }
      }
    }
    if (typeof note.front.title !== "string" || typeof note.front.created_at !== "string") add(issues, "error", "E010", note.file.relative, "Note requires string id, title, and created_at fields", typeof id === "string" ? id : undefined);
    if (!orderedKeys(note.front, NOTE_KEYS)) add(issues, "warning", "W062", note.file.relative, "Note front matter keys are not in canonical order", typeof id === "string" ? id : undefined);
    const entries = [...note.body.matchAll(ENTRY_PATTERN)].map((match) => ({ id: match[1]!, timestamp: match[2]!, index: match.index! }));
    if (entries.length === 0 || note.body.slice(0, entries[0]?.index ?? 0).trim() !== "") add(issues, "error", "E011", note.file.relative, "Note needs an entry marker and no body before e_001", typeof id === "string" ? id : undefined);
    if (!entries.every((entry, index) => entry.id === `e_${String(index + 1).padStart(3, "0")}`)) add(issues, "error", "E012", note.file.relative, "Entry IDs must increase from e_001", typeof id === "string" ? id : undefined);
    if (!entries.every((entry, index) => index === 0 || Date.parse(entry.timestamp) >= Date.parse(entries[index - 1]!.timestamp))) add(issues, "error", "E013", note.file.relative, "Entry timestamps must not decrease", typeof id === "string" ? id : undefined);
    for (const entry of entries) if (!validOffsetTimestamp(entry.timestamp)) add(issues, "error", "E015", note.file.relative, `Entry ${entry.id} timestamp must include a valid offset`, typeof id === "string" ? id : undefined);
    if (typeof note.front.created_at === "string" && !validOffsetTimestamp(note.front.created_at)) add(issues, "error", "E015", note.file.relative, "created_at must include a valid offset", typeof id === "string" ? id : undefined);
    if (entries[0] && note.front.created_at !== entries[0].timestamp) add(issues, "error", "E014", note.file.relative, "created_at must equal e_001 timestamp", typeof id === "string" ? id : undefined);
  }

  const exists = (scheme: string, id: string): boolean => scheme === "note" ? allIds.has(id) && id.startsWith("n_") : scheme === "media" ? media.has(id) : scheme === "stack" ? stacks.has(id) : albums.has(id);
  for (const note of notes) {
    for (const reference of refs(note.source)) {
      if (!exists(reference.scheme, reference.id)) add(issues, "error", reference.scheme === "media" ? "E021" : "E020", note.file.relative, `Missing ${reference.scheme} target ${reference.id}`, String(note.front.id ?? ""));
    }
    if (typeof note.front.subject === "string") {
      const match = note.front.subject.match(/^(media|stack|album):(.*)$/);
      if (!match || !exists(match[1]!, match[2]!)) add(issues, "error", "E025", note.file.relative, "subject target does not exist", String(note.front.id ?? ""));
    }
    for (const embed of note.source.matchAll(/!\[([^\]]*)\]\(([^)]+)\)/g)) {
      const alt = embed[1] ?? "";
      const urlId = embed[2]?.match(/\/media\/(m_[0-9a-f]{16})(?:[?#]|$)/)?.[1];
      if (!MEDIA_ID_PATTERN.test(alt)) add(issues, "error", "E022", note.file.relative, "Embed alt must be exactly one media ID", String(note.front.id ?? ""));
      else {
        if (!media.has(alt)) add(issues, "error", "E021", note.file.relative, `Missing media ${alt}`, String(note.front.id ?? ""));
        if (!urlId || urlId !== alt) add(issues, "error", "E023", note.file.relative, "Embed URL must contain the same media ID as alt", String(note.front.id ?? ""));
        try { await access(derivedPath(config, alt, 512)); } catch { add(issues, "warning", "W024", note.file.relative, `Derived image is missing for ${alt}`, String(note.front.id ?? "")); }
      }
    }
  }

  for (const stack of stacks.values()) {
    const members = Array.isArray(stack.members) ? stack.members : [];
    if (!members.includes(stack.cover)) add(issues, "error", "E030", `stacks/${stack.id}.yaml`, "Stack cover must be a member", stack.id);
    if (members.length < 2 || new Set(members).size !== members.length) add(issues, "error", "E031", `stacks/${stack.id}.yaml`, "Stack requires at least two distinct members", stack.id);
    for (const member of members) if (typeof member !== "string" || !media.has(member)) add(issues, "error", "E031", `stacks/${stack.id}.yaml`, `Missing stack member ${String(member)}`, stack.id);
  }

  for (const [id, album] of albums) {
    const members = Array.isArray(album.members) ? album.members : [];
    for (const member of members) {
      if (!member || typeof member !== "object") continue;
      const type = (member as Record<string, unknown>).type;
      const target = (member as Record<string, unknown>).id;
      if (type !== "media" && type !== "stack") add(issues, "error", "E020", `albums/${id}.yaml`, "Album members must be media or stack records", id);
      else if (typeof target !== "string" || !exists(type, target)) add(issues, "error", "E020", `albums/${id}.yaml`, `Missing album member ${type}:${String(target)}`, id);
    }
  }

  if (options.fix && !options.dryRun && fixed > 0) {
    const verified = await check(config);
    return {
      ...verified,
      started_at: startedAt,
      summary: { ...verified.summary, fixed },
    };
  }

  return {
    command: "check",
    started_at: startedAt,
    finished_at: utcTimestamp(),
    dry_run: Boolean(options.dryRun),
    summary: {
      notes: noteFiles.length,
      media: mediaFiles.length,
      stacks: stackFiles.length,
      albums: albumFiles.length,
      errors: issues.filter((issue) => issue.level === "error").length,
      warnings: issues.filter((issue) => issue.level === "warning").length,
      fixed,
    },
    issues,
  };
}
