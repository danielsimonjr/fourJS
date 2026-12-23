#!/usr/bin/env node
// Compare the gzip size of built example bundles with the limits in
// .size-limit.json. Build the examples first with `bun run examples:build`.
//
//   bun run size
//
// Run it in Node. Bun compresses with another library, and its results differ
// by up to 1%, which is more than the margin of some limits.
import { globSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const root = fileURLToPath(new URL("..", import.meta.url));
const units = { B: 1, kB: 1e3, MB: 1e6 };

/** Bytes in a limit such as "150 kB" or "3.20 MB". Units are decimal. */
export function parseLimit(text) {
  const match = /^(\d+(?:\.\d+)?) ?(B|kB|MB)$/.exec(text);
  if (!match) throw new Error(`Unknown size limit: ${JSON.stringify(text)}`);
  return Math.round(Number(match[1]) * units[match[2]]);
}

/** A size in the largest unit that keeps it at 1 or more. */
export function formatBytes(bytes) {
  const unit = bytes >= 1e6 ? "MB" : bytes >= 1e3 ? "kB" : "B";
  return `${Number((bytes / units[unit]).toFixed(2))} ${unit}`;
}

/**
 * Measure each entry. The size of an entry is the sum of its files, each
 * compressed alone, as a server sends them.
 * @param {{ path: string, limit: string, gzip: true }[]} entries
 * @param {string} directory folder that the paths start from
 */
export function measure(entries, directory) {
  if (!Array.isArray(entries) || entries.length === 0)
    throw new Error("The size configuration has no entries");
  return entries.map((entry) => {
    const { path, limit, gzip, ...other } = entry;
    if (typeof path !== "string" || gzip !== true || Object.keys(other).length)
      throw new Error(`Unsupported size entry: ${JSON.stringify(entry)}`);
    const maximum = parseLimit(limit);
    const files = globSync(path, { cwd: directory })
      .map((file) => join(directory, file))
      .filter((file) => statSync(file).isFile());
    const size = files.reduce(
      (total, file) =>
        total + gzipSync(readFileSync(file), { level: 9 }).length,
      0,
    );
    const passed = files.length > 0 && size <= maximum;
    return { path, files: files.length, size, maximum, passed };
  });
}

function main() {
  const directory = process.argv[2] ?? root;
  const config = readFileSync(join(directory, ".size-limit.json"), "utf8");
  const results = measure(JSON.parse(config), directory);
  for (const { path, files, size, maximum, passed } of results) {
    const text = files
      ? `${formatBytes(size)} of ${formatBytes(maximum)} gzip, ` +
        (passed
          ? `${String(maximum - size)} B left`
          : `${String(size - maximum)} B too large`)
      : "no files found, run `bun run examples:build`";
    (passed ? console.log : console.error)(
      `${passed ? "ok  " : "FAIL"} ${path}: ${text}`,
    );
  }
  const failed = results.filter(({ passed }) => !passed).length;
  if (failed) {
    console.error(`check-bundle-size: ${failed} of ${results.length} failed`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main();
