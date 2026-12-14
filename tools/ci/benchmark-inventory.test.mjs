import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { SUITE } from "../../benchmarks/harness.mjs";
test("document every registered workload once and keep the suite complete", () => {
  const base = new URL("../../benchmarks/", import.meta.url);
  const text = readFileSync(new URL("README.md", base), "utf8");
  const inventory = [
    ...text.matchAll(/^\|\s*\[([^\]]+\.mjs)\]\(([^)]+)\)/gm),
  ].map(([, name, file]) => {
    assert.equal(name, file);
    return file;
  });
  const workloads = SUITE.map((row) => row.file);
  assert.deepEqual(inventory, workloads);
  assert.deepEqual(
    readdirSync(base)
      .filter(
        (file) =>
          file.endsWith(".mjs") &&
          !["run-all.mjs", "harness.mjs"].includes(file),
      )
      .sort(),
    workloads.sort(),
  );
});
