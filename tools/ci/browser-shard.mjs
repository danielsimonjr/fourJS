import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { createRequire } from "node:module";

import { browserShards } from "./browser-shards.mjs";

const shardCount = 4;
const argument = process.argv[2] ?? "";
const shardNumbers = argument.split(",").map(Number);
if (
  !/^[1-4](,[1-4])*$/.test(argument) ||
  new Set(shardNumbers).size !== shardNumbers.length
)
  throw new Error(
    "Usage: node tools/ci/browser-shard.mjs <1|2|3|4 or comma-separated shards> [Playwright options]",
  );

const cli = createRequire(import.meta.url).resolve("@playwright/test/cli");
const inventory = spawnSync(
  process.execPath,
  [cli, "test", "--list", "--reporter=json"],
  {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
    maxBuffer: 32 * 1024 * 1024,
  },
);
if (inventory.error) throw inventory.error;
if (inventory.status !== 0) {
  process.stderr.write(inventory.stdout);
  process.exit(inventory.status ?? 1);
}
const { config, suites } = JSON.parse(inventory.stdout);
const means = JSON.parse(
  readFileSync(new URL("browser-file-timings.json", import.meta.url), "utf8"),
);
// Playwright's top-level suites identify entry files even for tests declared in shared helpers.
function countTests(suite) {
  return (
    suite.specs.reduce((count, spec) => count + spec.tests.length, 0) +
    (suite.suites ?? []).reduce((count, child) => count + countTests(child), 0)
  );
}

const files = suites.map((suite) => {
  const path = relative(process.cwd(), resolve(config.rootDir, suite.file))
    .split(sep)
    .join("/");
  const count = countTests(suite);
  return { path, count };
});
const shards = browserShards(files, means);
const options = process.argv.slice(3);
const buildProbes =
  process.env.FOURJS_BATCH_BROWSER_PROBES === "1" &&
  !options.includes("--list");

/** Isolate each grouped invocation's output so Playwright retains earlier failure traces. */
function optionsForShard(shard) {
  if (shardNumbers.length === 1) return options;
  const dir = "shard-" + shard;
  const end = options.indexOf("--");
  const args = options.slice(0, end === -1 ? options.length : end);
  const i = args.findLastIndex(
    (arg) => arg === "--output" || arg.startsWith("--output="),
  );
  if (i === -1)
    args.push("--output", resolve(config.projects[0].outputDir, dir));
  else if (args[i] === "--output") {
    if (args[i + 1] !== undefined) args[i + 1] = resolve(args[i + 1], dir);
  } else
    args[i] = "--output=" + resolve(args[i].slice("--output=".length), dir);
  return end === -1 ? args : args.concat(options.slice(end));
}

let probesReady = false;
for (const shard of shardNumbers) {
  const selected = shards[shard - 1];
  console.error(
    `Browser shard ${shard}/${shardCount}: ${selected.tests} tests across ${selected.files.length} files, ${selected.workers} worker(s), ${Math.round(selected.duration / 1000)} estimated worker-seconds.`,
  );
  if (!selected.files.length) continue;
  const env = { ...process.env };
  if (buildProbes && selected.workers > 1) {
    if (!probesReady) {
      const { buildBrowserProbes } = await import("./build-browser-probes.mjs");
      await buildBrowserProbes();
      probesReady = true;
    }
    env.FOURJS_BUILT_BROWSER_PROBES = "1";
  }
  // CLI positional filters match regular expressions against each entry file's absolute path.
  const filters = selected.files.map(
    (file) => resolve(file).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$",
  );
  const result = spawnSync(
    process.execPath,
    [
      cli,
      "test",
      "--workers",
      String(selected.workers),
      ...filters,
      ...optionsForShard(shard),
    ],
    { stdio: "inherit", env },
  );
  if (result.error) throw result.error;
  if (result.signal) process.exit(1);
  if (result.status !== 0) process.exitCode = result.status ?? 1;
  else if (
    process.env.FOURJS_BROWSER_RECEIPTS &&
    selected.tests > 0 &&
    options.length === 0
  )
    appendFileSync(
      process.env.FOURJS_BROWSER_RECEIPTS,
      `lane_${shard}=success\n`,
    );
}
