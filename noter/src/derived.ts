import { mkdir, readFile } from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import sharp from "sharp";
import { run } from "./process.js";
import { RAW_EXTENSIONS } from "./metadata.js";
import type { Config } from "./config.js";
import type { MediaRecord } from "./types.js";
import { atomicWrite } from "./fs.js";

function badge(kind: MediaRecord["kind"], width: number, height: number): Buffer | undefined {
  if (kind === "image") return undefined;
  const size = Math.min(Math.max(12, Math.round(width * 0.1)), width, height);
  const content = kind === "video"
    ? `<circle cx="${size / 2}" cy="${size / 2}" r="${size * 0.42}" fill="#111" fill-opacity=".72"/><path d="M${size * 0.4} ${size * 0.28}L${size * 0.76} ${size * 0.5}L${size * 0.4} ${size * 0.72}Z" fill="white"/>`
    : `<circle cx="${size / 2}" cy="${size / 2}" r="${size * 0.4}" fill="#111" fill-opacity=".72" stroke="white" stroke-width="3"/><text x="50%" y="56%" fill="white" font-family="sans-serif" font-size="${size * 0.25}" font-weight="700" text-anchor="middle">LIVE</text>`;
  return Buffer.from(`<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg">${content}</svg>`);
}

async function imageInput(path: string, record: MediaRecord): Promise<Buffer | string> {
  if (RAW_EXTENSIONS.has(extname(path).toLowerCase())) return run("exiftool", ["-b", "-PreviewImage", path]);
  const pairedVideo = record.kind === "video" && record.motion?.container === "paired" && typeof record.motion.still_media === "string";
  if (record.kind === "video" && !pairedVideo) {
    const interval = Math.max((record.duration_ms ?? 10_000) / 5_000, 0.1);
    return run("ffmpeg", ["-v", "error", "-i", path, "-vf", `fps=1/${interval},scale=480:-1,tile=5x1`, "-frames:v", "1", "-f", "image2pipe", "-vcodec", "mjpeg", "pipe:1"]);
  }
  return readFile(path);
}

export function derivedPath(config: Config, mediaId: string, size: 512 | 2048): string {
  const shard = mediaId.slice(2, 4);
  return join(config.paths.cache, "derived", shard, `${mediaId}-${size}.${size === 512 ? "webp" : "jpg"}`);
}

export async function generateDerived(config: Config, record: MediaRecord, sourcePath: string, sizes: Array<512 | 2048> = [512, 2048]): Promise<void> {
  const input = await imageInput(sourcePath, record);
  for (const size of sizes) {
    const edge = size === 512 ? config.scan.derived.small_max_edge : config.scan.derived.large_max_edge;
    const format = size === 512 ? "webp" : "jpeg";
    const output = derivedPath(config, record.id, size);
    await mkdir(dirname(output), { recursive: true });
    const resized = await sharp(input, { failOn: "error" }).rotate().resize({ width: edge, height: edge, fit: "inside", withoutEnlargement: true }).toBuffer({ resolveWithObject: true });
    const overlay = badge(record.kind, resized.info.width, resized.info.height);
    const pipeline = overlay ? sharp(resized.data).composite([{ input: overlay, gravity: "southeast" }]) : sharp(resized.data);
    const bytes = format === "webp"
      ? await pipeline.webp({ quality: config.scan.derived.quality }).toBuffer()
      : await pipeline.jpeg({ quality: config.scan.derived.quality }).toBuffer();
    await atomicWrite(output, bytes);
  }
}

export async function readDerived(config: Config, mediaId: string, size: 512 | 2048): Promise<Buffer> {
  return readFile(derivedPath(config, mediaId, size));
}
