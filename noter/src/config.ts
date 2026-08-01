import { readFile, realpath } from "node:fs/promises";
import { basename, dirname, join, parse, resolve } from "node:path";
import YAML from "yaml";
import { z } from "zod";

const configSchema = z.object({
  version: z.literal(1),
  paths: z.object({
    vault: z.string().min(1),
    cache: z.string().min(1),
    state: z.string().min(1),
  }),
  web: z.object({
    url_prefix: z.string().url().refine((value) => !new URL(value).port, "url_prefix must not contain a port"),
    listen: z.string().default("0.0.0.0:8080"),
    poll_interval_seconds: z.number().int().positive().default(60),
  }),
  scan: z.object({
    sources: z.array(z.string().min(1)).min(1),
    extensions: z.array(z.string().min(1)).min(1),
    derived: z.object({
      small_max_edge: z.number().int().positive().default(512),
      large_max_edge: z.number().int().positive().default(2048),
      quality: z.number().int().min(1).max(100).default(82),
    }),
  }),
}).superRefine((config, context) => {
  const prefix = new URL(config.web.url_prefix);
  if (prefix.pathname !== "/" || prefix.search || prefix.hash) context.addIssue({ code: "custom", path: ["web", "url_prefix"], message: "url_prefix must contain only scheme and host" });
  const normalized = (path: string) => process.platform === "win32" ? resolve(path).toLocaleLowerCase() : resolve(path);
  const overlaps = (left: string, right: string) => {
    const a = normalized(left);
    const b = normalized(right);
    return a === b || a.startsWith(`${b}/`) || a.startsWith(`${b}\\`) || b.startsWith(`${a}/`) || b.startsWith(`${a}\\`);
  };
  const writable = [["vault", config.paths.vault], ["cache", config.paths.cache], ["state", config.paths.state]] as const;
  for (let left = 0; left < writable.length; left += 1) {
    for (let right = left + 1; right < writable.length; right += 1) {
      if (overlaps(writable[left]![1], writable[right]![1])) context.addIssue({ code: "custom", path: ["paths", writable[right]![0]], message: `${writable[left]![0]} and ${writable[right]![0]} must be disjoint` });
    }
  }
  for (const [name, path] of writable) {
    if (config.scan.sources.some((source) => overlaps(path, source))) context.addIssue({ code: "custom", path: ["paths", name], message: `${name} must be disjoint from scan sources` });
  }
});

export type Config = z.infer<typeof configSchema>;
export class ConfigError extends Error {}

async function physicalPath(path: string): Promise<string> {
  let current = resolve(path);
  const missing: string[] = [];
  while (true) {
    try {
      const existing = await realpath(current);
      return join(existing, ...missing.reverse());
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      const parent = dirname(current);
      if (parent === current || current === parse(current).root) return resolve(path);
      missing.push(basename(current));
      current = parent;
    }
  }
}

async function validatePhysicalBoundaries(config: Config): Promise<void> {
  const paths = {
    vault: await physicalPath(config.paths.vault),
    cache: await physicalPath(config.paths.cache),
    state: await physicalPath(config.paths.state),
    sources: await Promise.all(config.scan.sources.map(physicalPath)),
  };
  const normalized = (path: string) => process.platform === "win32" ? path.toLocaleLowerCase() : path;
  const overlaps = (left: string, right: string) => {
    const a = normalized(left);
    const b = normalized(right);
    return a === b || a.startsWith(`${b}/`) || a.startsWith(`${b}\\`) || b.startsWith(`${a}/`) || b.startsWith(`${a}\\`);
  };
  const writable = [["vault", paths.vault], ["cache", paths.cache], ["state", paths.state]] as const;
  for (let left = 0; left < writable.length; left += 1) {
    for (let right = left + 1; right < writable.length; right += 1) {
      if (overlaps(writable[left]![1], writable[right]![1])) throw new Error(`${writable[left]![0]} and ${writable[right]![0]} resolve to overlapping locations`);
    }
  }
  for (const [name, path] of writable) {
    if (paths.sources.some((source) => overlaps(path, source))) throw new Error(`${name} resolves inside a scan source`);
  }
}

export async function loadConfig(path = "/config/config.yaml"): Promise<Config> {
  try {
    const absolutePath = resolve(path);
    const parsed = YAML.parse(await readFile(absolutePath, "utf8"));
    const config = configSchema.parse(parsed);
    await validatePhysicalBoundaries(config);
    return config;
  } catch (error) {
    throw new ConfigError(`Invalid configuration: ${(error as Error).message}`, { cause: error });
  }
}
