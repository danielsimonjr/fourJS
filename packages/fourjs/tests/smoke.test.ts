import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { it } from "vitest";

it("preserves package identities and isolates optional imports in Node", () => {
  // Test a fresh ESM graph so cached Vitest imports cannot hide a worker
  // dependency or bypass Node's actual package exports.
  execFileSync(process.execPath, ["./fixtures/umbrella.mjs"], {
    cwd: fileURLToPath(new URL(".", import.meta.url)),
  });
}, 30_000);
