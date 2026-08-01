import { describe, expect, it } from "vitest";
import { run } from "./process.js";

describe("external process limits", () => {
  it("terminates a command that exceeds its timeout", async () => {
    await expect(run(process.execPath, ["-e", "setTimeout(() => {}, 10000)"], undefined, { timeoutMs: 20 }))
      .rejects.toThrow("timed out");
  });

  it("rejects excessive output", async () => {
    await expect(run(process.execPath, ["-e", "process.stdout.write('x'.repeat(10000))"], undefined, { maxOutputBytes: 100 }))
      .rejects.toThrow("output limit");
  });
});
