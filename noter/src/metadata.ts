import { extname } from "node:path";
import { lookup } from "mime-types";
import { run } from "./process.js";
import type { MediaKind, MediaRecord } from "./types.js";

const VIDEO_EXTENSIONS = new Set([".mov", ".mp4", ".m4v", ".avi", ".mkv", ".webm"]);
export const RAW_EXTENSIONS = new Set([".raf", ".cr3", ".arw", ".dng", ".nef", ".rw2", ".orf"]);

export interface Metadata {
  kind: MediaKind;
  mime: string;
  takenAt?: string;
  takenAtLocal?: string;
  width?: number;
  height?: number;
  camera?: { make?: string; model?: string };
  gps?: { lat: number; lon: number };
  durationMs?: number;
  codec?: string;
  fps?: number;
  contentIdentifier?: string;
  motion?: Record<string, unknown>;
  dateTimeOriginal?: string;
}

function value(record: Record<string, unknown>, ...suffixes: string[]): unknown {
  for (const [key, candidate] of Object.entries(record)) {
    if (suffixes.some((suffix) => key === suffix || key.endsWith(`:${suffix}`))) return candidate;
  }
  return undefined;
}

function exifDate(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const match = raw.match(/^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!match || match[1] === "0000") return undefined;
  const value = `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}`;
  const parsed = new Date(`${value}Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().startsWith(`${value}.`) ? value : undefined;
}

function number(raw: unknown): number | undefined {
  return typeof raw === "number" && Number.isFinite(raw) ? raw : undefined;
}

function motionItem(raw: unknown): { length?: number; padding?: number } | undefined {
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const found = motionItem(item);
      if (found) return found;
    }
  } else if (raw && typeof raw === "object") {
    const object = raw as Record<string, unknown>;
    const semantic = Object.entries(object).find(([key]) => key === "Semantic" || key.endsWith(":Semantic"))?.[1];
    if (semantic === "MotionPhoto") {
      return {
        ...(number(Object.entries(object).find(([key]) => key === "Length" || key.endsWith(":Length"))?.[1]) !== undefined
          ? { length: number(Object.entries(object).find(([key]) => key === "Length" || key.endsWith(":Length"))?.[1])! }
          : {}),
        ...(number(Object.entries(object).find(([key]) => key === "Padding" || key.endsWith(":Padding"))?.[1]) !== undefined
          ? { padding: number(Object.entries(object).find(([key]) => key === "Padding" || key.endsWith(":Padding"))?.[1])! }
          : {}),
      };
    }
    for (const item of Object.values(object)) {
      const found = motionItem(item);
      if (found) return found;
    }
  }
  return undefined;
}

export async function extractMetadata(path: string, byteSize: number): Promise<Metadata> {
  const output = await run("exiftool", ["-json", "-n", "-G1", "-struct", path], undefined, { timeoutMs: 30_000, maxOutputBytes: 16 * 1024 * 1024 });
  const records = JSON.parse(output.toString("utf8")) as Record<string, unknown>[];
  return parseMetadata(records[0] ?? {}, path, byteSize);
}

export function parseMetadata(record: Record<string, unknown>, path: string, byteSize: number): Metadata {
  const extension = extname(path).toLowerCase();
  const mime = String(value(record, "MIMEType") ?? lookup(extension) ?? "application/octet-stream");
  const isVideo = mime.startsWith("video/") || VIDEO_EXTENSIONS.has(extension);
  const dateTimeOriginal = exifDate(value(record, "DateTimeOriginal", "CreateDate"));
  const offset = value(record, "OffsetTimeOriginal");
  const contentIdentifier = value(record, "ContentIdentifier", "MediaGroupUUID");
  const microVideoOffset = number(value(record, "MicroVideoOffset"));
  const containerDirectory = Object.entries(record).find(([key]) =>
    key === "ContainerDirectory"
    || key.endsWith(":ContainerDirectory")
    || key === "XMP-Container:Directory"
    || key.includes("Container:") && key.endsWith(":Directory"),
  )?.[1];
  const directoryMotion = motionItem(containerDirectory);
  const embedded = microVideoOffset !== undefined || directoryMotion !== undefined;
  let motion: Record<string, unknown> | undefined;
  if (embedded) {
    const length = microVideoOffset ?? directoryMotion?.length;
    const padding = directoryMotion?.padding ?? 0;
    const presentationUs = number(value(record, "MicroVideoPresentationTimestampUs", "MotionPhotoPresentationTimestampUs"));
    motion = {
      container: "embedded",
      ...(length === undefined ? {} : { video_offset: byteSize - length - padding, video_length: length }),
      ...(presentationUs !== undefined ? { key_frame_ms: Math.round(presentationUs / 1000) } : {}),
    };
  }

  const make = value(record, "Make");
  const model = value(record, "Model");
  const latitude = number(value(record, "GPSLatitude"));
  const longitude = number(value(record, "GPSLongitude"));
  const duration = number(value(record, "Duration"));
  const frameRate = number(value(record, "VideoFrameRate", "FrameRate"));
  const width = number(value(record, "ImageWidth", "ExifImageWidth", "SourceImageWidth"));
  const height = number(value(record, "ImageHeight", "ExifImageHeight", "SourceImageHeight"));

  return {
    kind: embedded ? "motion_photo" : isVideo ? "video" : "image",
    mime,
    ...(dateTimeOriginal && typeof offset === "string"
      ? { takenAt: `${dateTimeOriginal}${offset}` }
      : dateTimeOriginal ? { takenAtLocal: dateTimeOriginal } : {}),
    ...(width !== undefined ? { width } : {}),
    ...(height !== undefined ? { height } : {}),
    ...(typeof make === "string" || typeof model === "string"
      ? { camera: { ...(typeof make === "string" ? { make } : {}), ...(typeof model === "string" ? { model } : {}) } }
      : {}),
    ...(latitude !== undefined && longitude !== undefined ? { gps: { lat: latitude, lon: longitude } } : {}),
    ...(duration !== undefined ? { durationMs: Math.round(duration * 1000) } : {}),
    ...(typeof value(record, "CompressorName", "VideoCodec") === "string"
      ? { codec: String(value(record, "CompressorName", "VideoCodec")) }
      : {}),
    ...(frameRate !== undefined ? { fps: frameRate } : {}),
    ...(typeof contentIdentifier === "string" ? { contentIdentifier } : {}),
    ...(motion ? { motion } : {}),
    ...(dateTimeOriginal ? { dateTimeOriginal } : {}),
  };
}

export function applyMetadata(record: MediaRecord, metadata: Metadata): MediaRecord {
  return {
    ...record,
    kind: metadata.kind,
    mime: metadata.mime,
    ...(metadata.takenAt ? { taken_at: metadata.takenAt } : {}),
    ...(metadata.takenAtLocal ? { taken_at_local: metadata.takenAtLocal } : {}),
    ...(metadata.width !== undefined ? { width: metadata.width } : {}),
    ...(metadata.height !== undefined ? { height: metadata.height } : {}),
    ...(metadata.camera ? { camera: metadata.camera } : {}),
    ...(metadata.gps ? { gps: metadata.gps } : {}),
    ...(metadata.durationMs !== undefined ? { duration_ms: metadata.durationMs } : {}),
    ...(metadata.codec ? { codec: metadata.codec } : {}),
    ...(metadata.fps !== undefined ? { fps: metadata.fps } : {}),
    ...(metadata.motion ? { motion: metadata.motion } : {}),
  };
}
