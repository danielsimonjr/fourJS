import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { createRequire } from "node:module";

const shardCount = 4;
const shard = Number(process.argv[2]);
if (!Number.isInteger(shard) || shard < 1 || shard > shardCount)
  throw new Error(
    "Usage: node tools/ci/browser-shard.mjs <1|2|3|4> [Playwright options]",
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
const sortedMeans = Object.values(means).sort((a, b) => a - b);
const fallback = sortedMeans[Math.floor(sortedMeans.length / 2)];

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
  return { path, count, duration: count * (means[path] ?? fallback) };
});
files.sort(
  (a, b) =>
    b.duration - a.duration || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
);
const shards = Array.from({ length: shardCount }, () => ({
  files: [],
  duration: 0,
  tests: 0,
}));
for (const file of files) {
  const lightest = shards.reduce((a, b) => (a.duration <= b.duration ? a : b));
  lightest.files.push(file.path);
  lightest.duration += file.duration;
  lightest.tests += file.count;
}
const selected = shards[shard - 1];
console.error(
  `Browser shard ${shard}/${shardCount}: ${selected.tests} tests across ${selected.files.length} files, estimated ${Math.round(selected.duration / 1000)}s.`,
);
if (!selected.files.length) process.exit(0);
// CLI positional filters match regular expressions against each entry file's absolute path.
const filters = selected.files.map(
  (file) => resolve(file).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$",
);
const result = spawnSync(
  process.execPath,
  [cli, "test", ...filters, ...process.argv.slice(3)],
  { stdio: "inherit" },
);
if (result.error) throw result.error;
process.exit(result.status ?? 1);
