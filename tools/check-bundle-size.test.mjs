import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { formatBytes, measure, parseLimit } from "./check-bundle-size.mjs";

const script = fileURLToPath(new URL("check-bundle-size.mjs", import.meta.url));
const code = Array.from({ length: 400 }, (_, i) => `f${i}(${i * i});`).join("");
const size = gzipSync(code, { level: 9 }).length;

function workspace(t, entries) {
  const root = mkdtempSync(join(tmpdir(), "four-size-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "dist", "folder.js"), { recursive: true });
  for (const name of ["a.js", "b.js", "style.css"])
    writeFileSync(join(root, "dist", name), code);
  writeFileSync(join(root, ".size-limit.json"), JSON.stringify(entries));
  return root;
}

test("limits are decimal and unknown units fail", () => {
  assert.equal(parseLimit("150 kB"), 150_000);
  assert.equal(parseLimit("60.64 kB"), 60_640);
  assert.equal(parseLimit("64.1kB"), 64_100);
  assert.equal(parseLimit("3.20 MB"), 3_200_000);
  assert.equal(parseLimit("12 B"), 12);
  for (const text of ["150", "150 KB", "1 KiB", "2 s", "-1 kB", "", undefined])
    assert.throws(() => parseLimit(text), /Unknown size limit/);
  assert.deepEqual([999, 60_291, 3_058_859].map(formatBytes), [
    "999 B",
    "60.29 kB",
    "3.06 MB",
  ]);
});

test("an entry adds the gzip size of every file that matches", (t) => {
  const entry = { path: "dist/*.js", limit: `${size * 2} B`, gzip: true };
  const [exact, over] = measure(
    [entry, { ...entry, limit: `${size * 2 - 1} B` }],
    workspace(t, []),
  );
  assert.deepEqual(exact, {
    path: "dist/*.js",
    files: 2,
    size: size * 2,
    maximum: size * 2,
    passed: true,
  });
  assert.equal(over.passed, false);
});

test("entries with other options are rejected", (t) => {
  const root = workspace(t, []);
  const entry = { path: "dist/*.js", limit: "1 kB", gzip: true };
  for (const extra of [{ gzip: false }, { gzip: undefined }, { brotli: true }])
    assert.throws(
      () => measure([{ ...entry, ...extra }], root),
      /Unsupported size entry/,
    );
  assert.throws(() => measure([], root), /no entries/);
});

test("the command fails for a large bundle, a missing bundle and a bad limit", (t) => {
  const run = (...entries) => {
    const result = spawnSync(
      process.execPath,
      [script, workspace(t, entries)],
      { encoding: "utf8" },
    );
    return [result.status, result.stdout + result.stderr];
  };
  const small = { path: "dist/*.js", limit: "1 MB", gzip: true };
  const [passed, report] = run(small);
  assert.equal(passed, 0);
  assert.match(report, /^ok {3}dist\/\*\.js: .* of 1 MB gzip, \d+ B left$/m);
  const [large, excess] = run(small, { ...small, limit: "100 B" });
  assert.equal(large, 1);
  assert.match(
    excess,
    new RegExp(`FAIL dist/\\*\\.js: .*, ${size * 2 - 100} B too large`),
  );
  const [missing, hint] = run(small, { ...small, path: "gone/*.js" });
  assert.equal(missing, 1);
  assert.match(hint, /FAIL gone\/\*\.js: no files found/);
  // A folder that matches is not a bundle.
  assert.equal(run({ ...small, path: "dist/folder*" })[0], 1);
  assert.equal(run({ ...small, limit: "lots" })[0], 1);
});
