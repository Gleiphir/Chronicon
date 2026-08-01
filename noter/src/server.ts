import { createReadStream } from "node:fs";
import { randomUUID } from "node:crypto";
import { access, stat } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import Fastify from "fastify";
import fastifyStatic from "@fastify/static";
import { lookup } from "mime-types";
import { Cache } from "./cache.js";
import type { Config } from "./config.js";
import { derivedPath, generateDerived } from "./derived.js";
import { loadMedia } from "./media-store.js";
import { scan, type ScanProgress, type ScanReport } from "./scan.js";
import { createStack, StackValidationError, type CreateStackInput } from "./stack.js";
import { MEDIA_ID_PATTERN } from "./types.js";

interface ScanJob {
  status: "running" | "complete" | "failed";
  progress?: ScanProgress;
  report?: ScanReport;
  error?: string;
}

function inside(path: string, root: string): boolean {
  const relation = relative(resolve(root), resolve(path));
  return relation === "" || (!relation.startsWith("..") && !relation.startsWith("/") && !relation.startsWith("\\"));
}

async function validSource(cache: Cache, config: Config, record: { id: string; sha1: string }): Promise<string | undefined> {
  for (const path of cache.sources(record.id)) {
    if (!config.scan.sources.some((root) => inside(path, root))) continue;
    try {
      const information = await stat(path, { bigint: true });
      const hashes = cache.getHashes({ path, size: Number(information.size), mtimeNs: information.mtimeNs.toString(), inode: information.ino.toString() });
      if (hashes?.sha1 === record.sha1) return path;
    } catch {
      // Try another duplicate source path.
    }
  }
  return undefined;
}

export async function buildServer(config: Config, options: { serveWeb?: boolean; logger?: boolean } = {}) {
  const app = Fastify({ logger: options.logger ?? true });
  const jobs = new Map<string, ScanJob>();
  let activeScan: string | undefined;

  app.setErrorHandler((error, _request, reply) => {
    const failure = error instanceof Error ? error : new Error(String(error));
    const statusCode = (failure as Error & { statusCode?: number }).statusCode;
    const status = statusCode && statusCode >= 400 && statusCode < 500 ? statusCode : 500;
    return reply.code(status).send({ error: { code: status === 500 ? "INTERNAL_ERROR" : "BAD_REQUEST", message: failure.message } });
  });

  app.addHook("onRequest", async (request, reply) => {
    if (request.method !== "POST") return;
    const origin = request.headers.origin;
    if (origin && origin !== config.web.url_prefix) {
      return reply.code(403).send({ error: { code: "ORIGIN_FORBIDDEN", message: "Cross-origin write requests are not allowed" } });
    }
  });

  app.get("/api/health", async () => ({ status: "ok" }));
  app.get("/api/media", async () => ({
    items: (await loadMedia(config)).map(({ id, kind, taken_at, taken_at_local, width, height }) => ({
      id,
      kind,
      ...(taken_at ? { taken_at } : {}),
      ...(taken_at_local ? { taken_at_local } : {}),
      ...(width !== undefined ? { width } : {}),
      ...(height !== undefined ? { height } : {}),
    })),
    url_prefix: config.web.url_prefix,
    poll_interval_seconds: config.web.poll_interval_seconds,
  }));

  app.post<{ Body: CreateStackInput }>("/api/stacks", async (request, reply) => {
    try {
      const stack = await createStack(config, request.body);
      return reply.code(201).send({ stack });
    } catch (error) {
      if (error instanceof StackValidationError) return reply.code(400).send({ error: { code: "INVALID_STACK", message: error.message } });
      throw error;
    }
  });

  app.post("/api/scans", async (_request, reply) => {
    if (activeScan) return reply.code(409).send({ error: { code: "SCAN_RUNNING", message: "A scan is already running" } });
    const id = randomUUID();
    activeScan = id;
    jobs.set(id, { status: "running" });
    void scan(config, { onProgress: (progress) => jobs.set(id, { status: "running", progress }) })
      .then((report) => jobs.set(id, { status: "complete", report }))
      .catch((error: Error) => jobs.set(id, { status: "failed", error: error.message }))
      .finally(() => { activeScan = undefined; });
    return reply.code(202).send({ scan_id: id });
  });

  app.get<{ Params: { id: string } }>("/api/scans/:id", async (request, reply) => {
    const job = jobs.get(request.params.id);
    return job ?? reply.code(404).send({ error: { code: "SCAN_NOT_FOUND", message: "Scan job not found" } });
  });

  app.get<{ Params: { id: string }; Querystring: { size?: string } }>("/media/:id", async (request, reply) => {
    const { id } = request.params;
    if (!MEDIA_ID_PATTERN.test(id)) return reply.code(400).send({ error: { code: "INVALID_MEDIA_ID", message: "Invalid media ID" } });
    const records = await loadMedia(config);
    const record = records.find((candidate) => candidate.id === id);
    if (!record) return reply.code(404).send({ error: { code: "MEDIA_NOT_FOUND", message: "Media not found" } });
    if (request.query.size && !["preview", "full"].includes(request.query.size)) return reply.code(400).send({ error: { code: "INVALID_SIZE", message: "size must be preview or full" } });
    const cache = await Cache.open(config.paths.cache);
    try {
      const source = await validSource(cache, config, record);
      if (request.query.size === "full") {
        if (!source) return reply.code(404).send({ error: { code: "SOURCE_NOT_FOUND", message: "Original media is not currently available" } });
        try { await access(source); } catch { return reply.code(404).send({ error: { code: "SOURCE_NOT_FOUND", message: "Original media is not currently available" } }); }
        reply.header("Cache-Control", "public, max-age=31536000, immutable");
        reply.type(String(lookup(source) || "application/octet-stream"));
        return reply.send(createReadStream(source));
      }
      const size = request.query.size === "preview" ? 2048 : 512;
      const path = derivedPath(config, id, size);
      try {
        await access(path);
      } catch {
        if (!source) return reply.code(404).send({ error: { code: "DERIVED_NOT_FOUND", message: "Derived image and original source are unavailable" } });
        const stillId = record.motion?.container === "paired" && typeof record.motion.still_media === "string" ? record.motion.still_media : undefined;
        const stillRecord = stillId ? records.find((candidate) => candidate.id === stillId) : undefined;
        const derivativeSource = stillRecord ? await validSource(cache, config, stillRecord) : source;
        if (!derivativeSource) return reply.code(404).send({ error: { code: "SOURCE_NOT_FOUND", message: "Paired still source is unavailable" } });
        await generateDerived(config, record, derivativeSource, [size]);
      }
      reply.header("Cache-Control", "public, max-age=31536000, immutable");
      reply.type(size === 512 ? "image/webp" : "image/jpeg");
      return reply.send(createReadStream(path));
    } finally {
      cache.close();
    }
  });

  if (options.serveWeb !== false) {
    await app.register(fastifyStatic, {
      root: join(process.cwd(), "dist-web"),
      wildcard: false,
    });
  }
  app.setNotFoundHandler((request, reply) => {
    if (request.raw.url?.startsWith("/api/") || request.raw.url?.startsWith("/media/")) return reply.code(404).send({ error: { code: "NOT_FOUND", message: "Not found" } });
    if (options.serveWeb !== false) return reply.sendFile("index.html");
    return reply.code(404).send({ error: { code: "NOT_FOUND", message: "Not found" } });
  });
  return app;
}
