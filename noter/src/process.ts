import { spawn } from "node:child_process";

export async function run(
  command: string,
  args: string[],
  input?: Buffer,
  options: { timeoutMs?: number; maxOutputBytes?: number } = {},
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: [input ? "pipe" : "ignore", "pipe", "pipe"] });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    const maxOutput = options.maxOutputBytes ?? 256 * 1024 * 1024;
    let outputSize = 0;
    let settled = false;
    const finish = (error?: Error, value?: Buffer) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(value ?? Buffer.alloc(0));
    };
    const capture = (target: Buffer[]) => (chunk: Buffer) => {
      outputSize += chunk.length;
      if (outputSize > maxOutput) {
        child.kill("SIGKILL");
        finish(new Error(`${command} exceeded the ${maxOutput}-byte output limit`));
      } else target.push(chunk);
    };
    child.stdout!.on("data", capture(stdout));
    child.stderr!.on("data", capture(stderr));
    child.on("error", (error) => finish(error));
    child.on("close", (code) => {
      if (code === 0) finish(undefined, Buffer.concat(stdout));
      else finish(new Error(`${command} exited ${code}: ${Buffer.concat(stderr).toString("utf8").trim()}`));
    });
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish(new Error(`${command} timed out after ${options.timeoutMs ?? 120_000}ms`));
    }, options.timeoutMs ?? 120_000);
    if (input) child.stdin!.end(input);
  });
}
