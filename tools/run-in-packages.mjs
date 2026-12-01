/**
 * Run a command (or package script) across every `packages/*` directory
 * (RFC 0006).
 *
 * Replaces `pnpm -r --filter "./packages/*" …` for workspace sweeps. Packages
 * are visited in lexicographic order. Use `--concurrency=N` to bound parallel
 * work (CI runners OOM / time out glyph-atlas suites when every package runs
 * at once). The first non-zero exit wins; in-flight siblings are still allowed
 * to finish so logs stay readable, then the process exits with that status.
 *
 * Usage:
 *   bun tools/run-in-packages.mjs [--concurrency=N] [--shard=I/N] <cmd> [args…]
 *   bun tools/run-in-packages.mjs [--concurrency=N] [--shard=I/N] --script <name>
 */

import { readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

// `fileURLToPath`, not `.pathname`: on Windows the latter yields a leading-slash
// POSIX path (`/C:/Users/...`), which `join` turns into `\C:\Users\...` and every
// filesystem call then rejects — `bun run test` and `bun run coverage` both died
// before a single package ran. Invisible on CI, where no translation is needed.
// This matches check-docs.mjs, check-spec.mjs, apply-publish-names.mjs and
// generate-compatibility.mjs, which all already resolve their root this way.
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const packagesRoot = join(root, "packages");
const argv = process.argv.slice(2);

let concurrency = 1;
let scriptName = null;
let shard = 1;
let shardCount = 1;
const cmdArgs = [];

for (let i = 0; i < argv.length; i++) {
  const arg = argv[i];
  if (arg.startsWith("--shard=")) {
    const selection = /^--shard=(\d+)\/(\d+)$/.exec(arg);
    if (!selection) throw new Error("Expected --shard=index/count.");
    shard = Number(selection[1]);
    shardCount = Number(selection[2]);
    if (shard < 1 || shard > shardCount || !Number.isSafeInteger(shardCount))
      throw new Error("Shard index must be between one and the shard count.");
    continue;
  }
  if (arg === "--sequential") {
    concurrency = 1;
    continue;
  }
  if (arg.startsWith("--concurrency=")) {
    concurrency = Number(arg.slice("--concurrency=".length));
    continue;
  }
  if (arg === "--concurrency") {
    concurrency = Number(argv[++i]);
    continue;
  }
  if (arg === "--script") {
    scriptName = argv[++i];
    continue;
  }
  cmdArgs.push(arg);
}

if (
  !Number.isInteger(concurrency) ||
  concurrency < 1 ||
  (scriptName == null && cmdArgs.length === 0) ||
  (scriptName != null && cmdArgs.length !== 0)
) {
  console.error(
    "usage: bun tools/run-in-packages.mjs [--concurrency=N] [--shard=I/N] (<cmd> [args…] | --script <name>)",
  );
  process.exit(2);
}

const packages = readdirSync(packagesRoot)
  .filter((name) => {
    try {
      return statSync(join(packagesRoot, name)).isDirectory();
    } catch {
      return false;
    }
  })
  .sort()
  .filter((_, index) => index % shardCount === shard - 1);

function runOne(name) {
  const cwd = join(packagesRoot, name);
  const command = scriptName == null ? cmdArgs[0] : "bun";
  const args =
    scriptName == null ? cmdArgs.slice(1) : ["run", "--silent", scriptName];
  console.log(`\n▸ ${name}`);
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd,
      stdio: "inherit",
      shell: false,
      env: process.env,
    });
    child.on("error", (error) => {
      console.error(error);
      resolve(1);
    });
    child.on("exit", (code, signal) => {
      if (signal) {
        resolve(1);
        return;
      }
      resolve(code ?? 1);
    });
  });
}

async function main() {
  let next = 0;
  let failure = 0;
  const workers = Array.from(
    { length: Math.min(concurrency, packages.length) },
    async () => {
      while (next < packages.length) {
        const index = next++;
        const code = await runOne(packages[index]);
        if (code !== 0 && failure === 0) failure = code;
      }
    },
  );
  await Promise.all(workers);
  if (failure !== 0) process.exit(failure);
}

await main();
