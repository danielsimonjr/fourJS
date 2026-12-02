#!/usr/bin/env node
// Verify the machine-readable three/tsl parity score and guard against regressions.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import {
  buildParityScoreDocument,
  compareParityScoreBaseline,
  validateParityScoreDocument,
} from "./docs/parity-score-ledger.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ledgerPath = "docs/parity-score.json";

const { values } = parseArgs({
  options: {
    write: { type: "boolean", default: false },
    verify: { type: "boolean", default: false },
    baseline: { type: "string" },
  },
});

function loadBaseline(sha) {
  if (!sha || !/^[0-9a-f]{40}$/i.test(sha)) return null;
  try {
    const raw = execFileSync("git", ["show", `${sha}:${ledgerPath}`], {
      cwd: root,
      encoding: "utf8",
    });
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function report(errors) {
  for (const message of errors) console.error(`check-parity-score: ${message}`);
  if (errors.length) process.exit(1);
}

const baselineSha =
  values.baseline ?? process.env.PARITY_SCORE_BASE_SHA ?? process.env.BASE_SHA;
const rebuilt = buildParityScoreDocument();

if (values.write) {
  writeFileSync(
    join(root, ledgerPath),
    JSON.stringify(rebuilt, null, 2) + "\n",
    "utf8",
  );
  console.log(`Wrote ${ledgerPath} (${rebuilt.creditedLowerBound} credited)`);
  process.exit(0);
}

const committed = JSON.parse(readFileSync(join(root, ledgerPath), "utf8"));

const errors = [];

function scoreBody(doc) {
  const clone = structuredClone(doc);
  delete clone.fourJSRevision;
  return clone;
}

if (values.verify) {
  const a = JSON.stringify(scoreBody(rebuilt));
  const b = JSON.stringify(scoreBody(committed));
  if (a !== b)
    errors.push(
      "Committed parity-score.json does not match regeneration from ledgers and inventory",
    );
}

const validation = validateParityScoreDocument(committed);
errors.push(...validation.errors);

const baseline = loadBaseline(baselineSha);
if (baseline) errors.push(...compareParityScoreBaseline(committed, baseline));

report(errors);
console.log(
  `check-parity-score: ${validation.nameCount} credited (${committed.creditedLowerBound} of ${committed.totalPublicBindings})`,
);
