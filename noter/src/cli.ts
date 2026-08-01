#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { Command } from "commander";
import { CommanderError } from "commander";
import { ZodError } from "zod";
import { check } from "./check.js";
import { ConfigError, loadConfig } from "./config.js";
import { scan } from "./scan.js";
import { buildServer } from "./server.js";
import { createStack, StackValidationError, type CreateStackInput } from "./stack.js";

const program = new Command().name("pn").description("Plain-text photo notebook tools").version("0.1.0").exitOverride();

function configOption(command: Command): Command {
  return command.option("--config <path>", "configuration file", "/config/config.yaml");
}

configOption(program.command("scan").description("scan read-only original media"))
  .option("--dry-run", "report changes without writing")
  .option("--json", "write structured JSON to stdout")
  .option("-v, --verbose", "show per-file progress")
  .action(async (options) => {
    const config = await loadConfig(options.config);
    const report = await scan(config, {
      dryRun: Boolean(options.dryRun),
      ...(options.verbose ? { onProgress: (progress: import("./scan.js").ScanProgress) => { process.stderr.write(`${progress.phase} ${progress.completed}/${progress.total}${progress.path ? ` ${progress.path}` : ""}\n`); } } : {}),
    });
    process.stdout.write(`${options.json ? JSON.stringify(report) : JSON.stringify(report, null, 2)}\n`);
    if (report.summary.failed > 0) process.exitCode = 4;
  });

configOption(program.command("check").description("validate the vault"))
  .option("--fix", "apply whitelisted fixes")
  .option("--dry-run", "report fixes without writing")
  .option("--json", "write structured JSON to stdout")
  .action(async (options) => {
    const config = await loadConfig(options.config);
    const report = await check(config, { fix: Boolean(options.fix), dryRun: Boolean(options.dryRun) });
    process.stdout.write(`${options.json ? JSON.stringify(report) : JSON.stringify(report, null, 2)}\n`);
    if (report.summary.errors > 0) process.exitCode = 3;
  });

const stack = program.command("stack").description("stack operations");
configOption(stack.command("create"))
  .description("create an ordered media stack")
  .option("--cover <media-id>", "cover media ID")
  .option("--title <title>", "optional stack title", "")
  .option("--member <media-id...>", "ordered media IDs")
  .option("--input <path>", "read JSON input from a file or - for stdin")
  .option("--json", "write structured JSON to stdout")
  .action(async (options) => {
    const config = await loadConfig(options.config);
    let input: CreateStackInput = { title: options.title, cover: options.cover ?? "", members: options.member ?? [] };
    if (options.input) {
      const text = options.input === "-" ? await new Promise<string>((resolve) => {
        let value = "";
        process.stdin.setEncoding("utf8");
        process.stdin.on("data", (chunk) => { value += chunk; });
        process.stdin.on("end", () => resolve(value));
      }) : await readFile(options.input, "utf8");
      input = JSON.parse(text) as CreateStackInput;
    }
    const stack = await createStack(config, input);
    process.stdout.write(`${options.json ? JSON.stringify({ stack }) : `stack:${stack.id}`}\n`);
  });

configOption(program.command("serve").description("serve the WebUI and media"))
  .action(async (options) => {
    const config = await loadConfig(options.config);
    const [host, portText] = config.web.listen.split(":");
    const app = await buildServer(config);
    await app.listen({ host: host || "0.0.0.0", port: Number(portText || 8080) });
  });

program.parseAsync().catch((error: Error) => {
  if (error instanceof CommanderError) {
    process.exitCode = error.exitCode === 0 ? 0 : 2;
    return;
  }
  process.stderr.write(`${error.message}\n`);
  process.exitCode = error instanceof ConfigError || error instanceof ZodError || error instanceof SyntaxError || error instanceof StackValidationError ? 2 : 1;
});
