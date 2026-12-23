#!/usr/bin/env node
// Verify the machine-readable three/tsl parity score and guard against regressions.
// The evidence was recorded while the tests compared fourJS with three 0.187.0. This
// check needs neither that package nor Git history, apart from an optional baseline.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import {
  buildParityScoreDocument,
  compareParityScoreBaseline,
  validateParityScoreDocument,
} from "./docs/parity-score-ledger.mjs";
import { methodCoverageErrors } from "./docs/public-surface.mjs";
import {
  methodEvidenceErrors,
  methodIdentityErrors,
  methodReasonErrors,
  reviewMethods,
} from "./docs/three-method-review.mjs";
import { recordedInventory } from "./docs/three-method-sites.mjs";
import { comparisonRevision } from "./docs/three-test-sources.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ledgerPath = "docs/parity-score.json";

/**
 * Run a git command in the repository.
 * @param {string[]} args
 * @param {import("node:child_process").ExecFileSyncOptions} [options]
 */
function git(args, options = {}) {
  return execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    ...options,
  });
}

/**
 * Report whether a commit object is already present locally.
 * @param {string} sha
 */
function commitExists(sha) {
  try {
    git(["cat-file", "-e", `${sha}^{commit}`], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

/**
 * Shallow CI checkouts do not contain the base commit. Fetch that one commit
 * when a full SHA was provided so a missing history cannot skip the comparison.
 * @param {string} sha
 */
function ensureCommit(sha) {
  if (commitExists(sha)) return true;
  try {
    git(["fetch", "--depth=1", "origin", sha], {
      stdio: "pipe",
      timeout: 120_000,
    });
  } catch {
    return false;
  }
  return commitExists(sha);
}

/**
 * Load docs/parity-score.json from a commit.
 * A missing file means the ledger has not landed yet (no regression to prove).
 * A missing commit is a failure: the check must not treat it as an empty baseline.
 * @param {string | undefined} sha
 * @returns {{ doc: object | null, errors: string[] }}
 */
export function loadBaselineCommit(sha) {
  if (!sha) return { doc: null, errors: [] };
  if (!/^[0-9a-f]{40}$/i.test(sha)) {
    return {
      doc: null,
      errors: [`Baseline SHA is not a full commit id: ${sha}`],
    };
  }
  if (!ensureCommit(sha)) {
    return {
      doc: null,
      errors: [
        `Baseline commit ${sha} is not available; refusing to skip the non-regression check`,
      ],
    };
  }
  try {
    const raw = git(["show", `${sha}:${ledgerPath}`]);
    return { doc: JSON.parse(raw), errors: [] };
  } catch (error) {
    const message = String(
      error && typeof error === "object" && "stderr" in error
        ? error.stderr
        : "",
    );
    if (
      message.includes("does not exist") ||
      message.includes("exists on disk, but not in")
    ) {
      return { doc: null, errors: [] };
    }
    return {
      doc: null,
      errors: [`Could not read ${ledgerPath} at ${sha}`],
    };
  }
}

/**
 * Errors for one committed ledger against an optional baseline document.
 * @param {object} committed
 * @param {{ rebuilt?: object, baseline?: object | null, verify?: boolean }} [options]
 */
export function collectParityScoreErrors(committed, options = {}) {
  const errors = [];
  if (options.verify) {
    if (!options.rebuilt) {
      errors.push("Regenerated ledger is required for --verify");
    } else if (JSON.stringify(options.rebuilt) !== JSON.stringify(committed)) {
      errors.push(
        "Committed parity-score.json does not match regeneration from ledgers and inventory",
      );
    }
  }
  const validation = validateParityScoreDocument(committed);
  errors.push(...validation.errors);
  if (options.baseline) {
    errors.push(...compareParityScoreBaseline(committed, options.baseline));
  }
  return { errors, validation };
}

/** Parse a JSON file next to the documentation tools. */
function readRecord(name) {
  return JSON.parse(readFileSync(join(root, "tools/docs", name), "utf8"));
}

/**
 * Check the recorded method calls against the r187 classes and the test tree.
 * @param {object} [record] parsed r187-method-calls.json
 * @returns {{ errors: string[], called: number, catalogued: number }}
 */
export function checkMethodEvidence(
  record = readRecord("r187-method-calls.json"),
) {
  const fixtures = readRecord("r187-method-fixtures.json");
  const errors = methodEvidenceErrors(record, fixtures, (path) =>
    existsSync(join(root, path)),
  );
  if (record.revision !== comparisonRevision)
    errors.push("Method calls were not recorded at " + comparisonRevision);
  const inventory = recordedInventory(record);
  const review = reviewMethods(
    inventory,
    [
      ...Object.keys(record.calls ?? {}),
      ...Object.keys({ ...fixtures.dynamic, ...fixtures.indirect }),
    ],
    fixtures,
  );
  errors.push(
    ...methodReasonErrors(review, fixtures.remaining),
    ...methodCoverageErrors(
      inventory.families,
      readRecord("r187-method-floors.json"),
    ),
    ...methodIdentityErrors(inventory.ownMethods),
  );
  const rows = Object.values(inventory.families);
  return {
    errors,
    called: rows.reduce((sum, row) => sum + row.methodsWithSite, 0),
    catalogued: rows.reduce((sum, row) => sum + row.ownMethods, 0),
  };
}

function report(errors) {
  for (const message of errors) console.error(`check-parity-score: ${message}`);
  if (errors.length) process.exit(1);
}

function main() {
  const { values } = parseArgs({
    options: {
      write: { type: "boolean", default: false },
      verify: { type: "boolean", default: false },
      baseline: { type: "string" },
      "baseline-file": { type: "string" },
    },
  });

  const needsRebuild = values.write || values.verify;
  const rebuilt = needsRebuild ? buildParityScoreDocument() : null;

  if (values.write && rebuilt) {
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
  let baseline = null;
  if (values["baseline-file"]) {
    baseline = JSON.parse(readFileSync(values["baseline-file"], "utf8"));
  } else {
    const sha =
      values.baseline ??
      process.env.PARITY_SCORE_BASE_SHA ??
      process.env.BASE_SHA;
    const loaded = loadBaselineCommit(sha);
    errors.push(...loaded.errors);
    baseline = loaded.doc;
  }

  const result = collectParityScoreErrors(committed, {
    rebuilt,
    baseline,
    verify: values.verify,
  });
  errors.push(...result.errors);
  const methods = checkMethodEvidence();
  errors.push(...methods.errors);
  report(errors);
  console.log(
    "Recorded direct method calls:",
    methods.called,
    "of",
    methods.catalogued,
    "methods",
  );
  const surface = committed.publicSurface;
  console.log(
    "Public names:",
    surface.distinctNames,
    "distinct,",
    surface.outsideTsl,
    "outside TSL,",
    Object.keys(surface.comparedOutsideTsl).length,
    "with reviewed non-TSL comparisons",
  );
  console.log(
    `check-parity-score: ${result.validation.nameCount} credited (${committed.creditedLowerBound} of ${committed.totalPublicBindings})`,
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
