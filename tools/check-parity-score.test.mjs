// Regression tests for the three/tsl parity score guard.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import {
  buildParityScoreDocument,
  compareParityScoreBaseline,
  validateParityScoreDocument,
} from "./docs/parity-score-ledger.mjs";

const root = new URL("..", import.meta.url).pathname;

test("the committed parity score matches ledger regeneration", () => {
  const result = spawnSync(
    "node",
    ["tools/check-parity-score.mjs", "--verify"],
    { cwd: root, encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr || result.stdout);
});

test("validate rejects a missing evidence file", () => {
  const doc = buildParityScoreDocument();
  const [first] = Object.keys(doc.credited);
  doc.credited[first] = {
    ...doc.credited[first],
    evidence: "missing/fixture.ts",
  };
  const { errors } = validateParityScoreDocument(doc);
  assert.ok(errors.some((e) => e.includes("Missing evidence file")));
});

test("baseline comparison rejects credit removal", () => {
  const doc = buildParityScoreDocument();
  const baseline = structuredClone(doc);
  const [victim] = Object.keys(doc.credited);
  const source = baseline.credited[victim].source;
  delete doc.credited[victim];
  doc.creditedLowerBound -= 1;
  if (source === "outside") doc.outsideBehavioralCredit -= 1;
  else doc.inventoryCredit -= 1;
  const errors = compareParityScoreBaseline(doc, baseline);
  assert.ok(errors.some((e) => e.includes("Removed credited name")));
  assert.ok(errors.some((e) => e.includes("regressed")));
});

test("baseline comparison allows strictly increased credit", () => {
  const doc = buildParityScoreDocument();
  const baseline = structuredClone(doc);
  doc.credited["__synthetic_future__"] = {
    evidence: "docs/R187-TSL-ENTRYPOINT.md",
    source: "outside",
  };
  doc.creditedLowerBound += 1;
  doc.outsideBehavioralCredit += 1;
  const errors = compareParityScoreBaseline(doc, baseline);
  assert.deepEqual(errors, []);
});

test("CI workflows invoke the parity score check", () => {
  const work = readFileSync(
    join(root, ".github/workflows/ci-work.yml"),
    "utf8",
  );
  assert.match(work, /node tools\/check-parity-score\.mjs/);
  const proseBlock = work.slice(
    work.indexOf("Verify ledger formatting"),
    work.indexOf("checks:"),
  );
  assert.match(proseBlock, /check-parity-score/);
  const fullBlock = work.slice(
    work.indexOf("Check documentation truth"),
    work.indexOf("Check compatibility tables"),
  );
  assert.match(fullBlock, /check-parity-score/);
});
