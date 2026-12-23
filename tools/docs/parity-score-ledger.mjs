// Build and validate the machine-readable three/tsl parity score ledger.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { publicSurface, publicSurfaceErrors } from "./public-surface.mjs";
import { comparisonRevision } from "./three-test-sources.mjs";
import { tslInventory } from "./three-tsl-inventory.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");

/** Credits recorded while the tests ran three. A smaller ledger lost evidence. */
const RECORDED_CREDIT = { tsl: 815, outsideTsl: 482 };

const INVENTORY_EVIDENCE = {
  core: "docs/R187-TSL-CORE.md",
  accessors: "docs/R187-TSL-ACCESSORS.md",
  mathUtils: "docs/R187-TSL-MATH-UTILITIES.md",
  compute: "docs/R187-TSL-COMPUTE.md",
};

const LEDGER_SOURCES = [
  "docs/R187-PARITY-STATUS.md",
  "docs/R187-TSL-ENTRYPOINT.md",
];

const PROSE_FILES = [
  "docs/R187-PARITY-STATUS.md",
  "docs/R187-TSL-ENTRYPOINT.md",
];

/** Repository-relative path with forward slashes. */
function normalizePath(path) {
  return path.split(/[/\\]/).join("/").replace(/^\.\//, "");
}

/** Repository-relative local paths linked from a markdown evidence cell, in order. */
export function evidencePaths(markdownCell, sourceFile) {
  const matches = [...markdownCell.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)].map(
    (m) => m[1],
  );
  const paths = [];
  for (const href of matches) {
    if (/^https?:\/\//.test(href)) continue;
    const [path] = href.split("#");
    if (!path) continue;
    const abs = join(dirname(join(root, sourceFile)), path);
    const rel = normalizePath(relative(root, abs));
    if (!rel.startsWith("..") && !paths.includes(rel)) paths.push(rel);
  }
  return paths;
}

/** First repository-relative evidence path from a markdown evidence cell. */
export function primaryEvidencePath(markdownCell, sourceFile) {
  return evidencePaths(markdownCell, sourceFile)[0] ?? null;
}

const evidenceText = new Map();

/**
 * Read a repository file once and test whether it contains an export name.
 * @param {string} rel repository-relative path
 * @param {string} name
 */
function fileMentions(rel, name) {
  let text = evidenceText.get(rel);
  if (text === undefined) {
    const abs = join(root, rel);
    text = existsSync(abs) ? readFileSync(abs, "utf8") : "";
    evidenceText.set(rel, text);
  }
  return text.includes(name);
}

/** Parses backtick identifier lists in ledger table cells. */
function parseBacktickNames(cell) {
  return [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1].trim());
}

/**
 * Outside-inventory behavioral credits recorded in parity prose ledgers.
 * A row may link several files. The recorded choice stands while the row links to
 * it, because the fixture need not name the r187 export any more. A new name uses
 * the first linked file that mentions it.
 * @param {Record<string, { evidence: string }>} [recorded] credited names to retain
 * @returns {Map<string, string>} r187 export name → evidence path
 */
export function parseOutsideCreditsFromDocs(recorded = {}) {
  /** @type {Map<string, string>} */
  const credits = new Map();

  const mergeRow = (names, evidenceCell, sourceFile) => {
    const paths = evidencePaths(evidenceCell, sourceFile);
    assert.ok(
      paths.length,
      `No local evidence path in ${sourceFile} for ${names.join(", ")}`,
    );
    for (const name of names) {
      const previous = recorded[name]?.evidence;
      const evidence = paths.includes(previous)
        ? previous
        : (paths.find((rel) => fileMentions(rel, name)) ?? paths[0]);
      const prior = credits.get(name);
      if (prior && prior !== evidence) {
        assert.equal(
          prior,
          evidence,
          `Conflicting evidence for ${name}: ${prior} vs ${evidence}`,
        );
      }
      credits.set(name, evidence);
    }
  };

  const status = readFileSync(join(root, "docs/R187-PARITY-STATUS.md"), "utf8");
  const statusSlice = status.match(
    /### Public shader entry point\n\n([\s\S]*?)\n\nThe following groups/,
  )?.[1];
  assert.ok(statusSlice, "Missing public shader entry point table");
  for (const row of statusSlice.matchAll(
    /^\| ([^|]+) \| ([^|]+) \| ([^|]+) \|$/gm,
  )) {
    const behavior = row[1].trim();
    if (behavior === "Behavior" || behavior.startsWith("---")) continue;
    const names = parseBacktickNames(row[2]);
    if (!names.length) continue;
    mergeRow(names, row[3], "docs/R187-PARITY-STATUS.md");
  }

  const entry = readFileSync(join(root, "docs/R187-TSL-ENTRYPOINT.md"), "utf8");
  const comparisonSections = [
    "## Named comparisons through #1359",
    "## Named comparisons through #1361",
    "## Named comparisons through #1371",
    "## Named comparisons through #1374",
    "## Named comparisons through #1375",
    "## Named comparisons through #1377",
    "## Named comparisons through #1381",
    "## Named comparisons through #1378",
    "## Named comparisons through #1396",
    "## Named comparisons through #1390",
    "## Named comparisons through #1379",
    "## Named comparisons through #1391",
    "## Named comparisons through #1392a",
    "## Named comparisons through #1392b",
    "## Named comparisons through #1393",
    "## Named comparisons through #1376",
    "## Named comparisons through #1395a",
    "## Named comparisons through #1395b",
    "## Named comparisons through #1382a",
    "## Named comparisons through #1394a",
    "## Named comparisons through #1394b",
    "## Named comparisons through #1380a",
    "## Named comparisons through #1380c",
    "## Named comparisons through #1382b",
    "## Named comparisons through #1380b lighting contexts",
    "## Named comparisons through #1398c",
    "## Named comparisons through #1398a",
    "## Named comparisons through #1397a",
    "## Named comparisons through #1397b",
    "## Named comparisons through #1380b shadow nodes",
    "## Named comparisons through #1398d",
    "## Named comparisons through #1399",
    "## Named comparisons through #1399 pmrem texture",
    "## Named comparisons through #1398b",
    "## Named comparisons through #1464 remainder-a",
    "## Named comparisons through #1464 remainder-b",
    "## Named comparisons through #1428",
  ];
  for (const heading of comparisonSections) {
    const start = entry.indexOf(heading);
    assert.ok(start >= 0, `Missing ${heading}`);
    const next = entry.indexOf("\n## ", start + heading.length);
    const slice = entry.slice(start, next < 0 ? undefined : next);
    for (const row of slice.matchAll(
      /^\| ([^|]+) \| ([^|]+) \| ([^|]+) \|$/gm,
    )) {
      const lead = row[1].trim();
      if (
        lead === "Merged group" ||
        lead === "Group" ||
        lead.startsWith("---") ||
        lead.startsWith("Group ")
      )
        continue;
      if (!lead.startsWith("#")) continue;
      const names = parseBacktickNames(row[2]);
      if (!names.length) continue;
      mergeRow(names, row[3], "docs/R187-TSL-ENTRYPOINT.md");
    }
  }

  return credits;
}

/**
 * Builds the parity score document from the recorded surface and prose ledgers.
 * @param {object} [recorded] ledger whose evidence choices are retained
 * @returns {object}
 */
export function buildParityScoreDocument(
  recorded = JSON.parse(
    readFileSync(join(root, "docs/parity-score.json"), "utf8"),
  ),
) {
  const audit = tslInventory();
  const outsideFromDocs = parseOutsideCreditsFromDocs(recorded.credited);
  /** @type {Record<string, { evidence: string, source: string }>} */
  const credited = {};

  for (const [name, record] of Object.entries(audit.bindings)) {
    if (record.inventory) {
      const evidence = INVENTORY_EVIDENCE[record.inventory];
      assert.ok(evidence, `Unknown inventory ${record.inventory} for ${name}`);
      credited[name] = { evidence, source: "inventory" };
    }
  }

  for (const [name, evidence] of outsideFromDocs) {
    const binding = audit.bindings[name];
    assert.ok(binding, `Credited unknown export: ${name}`);
    assert.ok(
      !binding.inventory,
      `Outside credit listed under inventory: ${name}`,
    );
    credited[name] = { evidence, source: "outside" };
  }

  const inventoryCredit = Object.values(credited).filter(
    (r) => r.source === "inventory",
  ).length;
  const outsideCredit = Object.values(credited).filter(
    (r) => r.source === "outside",
  ).length;
  const creditedLowerBound = inventoryCredit + outsideCredit;

  assert.equal(
    audit.entryNames,
    819,
    "three/tsl public surface changed; the 819 denominator is the tracked r187 route",
  );

  const names = Object.keys(credited).sort((a, b) => a.localeCompare(b));
  const ordered = {};
  for (const name of names) ordered[name] = credited[name];

  return {
    schemaVersion: 1,
    route: "three/tsl",
    threeRevision: audit.three,
    comparisonRevision,
    totalPublicBindings: audit.entryNames,
    inventoryCredit,
    outsideBehavioralCredit: outsideCredit,
    creditedLowerBound,
    publicSurface: publicSurface(),
    ledgerSources: LEDGER_SOURCES,
    credited: ordered,
  };
}

/**
 * Prose patterns whose first match is the current lower bound.
 * Later matches in the same file are historical revision notes.
 * @returns {{ file: string, pattern: RegExp, label: string }[]}
 */
function proseBoundPatterns() {
  return [
    {
      file: "docs/R187-PARITY-STATUS.md",
      pattern: /\*\*(\d+) of 819 public TSL bindings\*\*/g,
      label: "parity status public shader bound",
    },
    {
      file: "docs/R187-TSL-ENTRYPOINT.md",
      pattern: /documented lower bound is \*\*(\d+) of 819\*\*/g,
      label: "TSL entry-point opening bound",
    },
  ];
}

/**
 * Verifies the first published lower bound in each ledger file.
 * A later sentence with the right number does not cover a stale opening line.
 * @param {number} expected credited lower bound the prose must publish
 */
export function checkCurrentProseBound(expected, rootDir = root) {
  const errors = [];
  for (const { file, pattern, label } of proseBoundPatterns()) {
    const text = readFileSync(join(rootDir, file), "utf8");
    pattern.lastIndex = 0;
    const match = pattern.exec(text);
    if (!match) {
      errors.push(`Prose missing a lower bound at ${label} (${file})`);
      continue;
    }
    const published = Number(match[1]);
    if (published !== expected) {
      errors.push(
        `Prose bound ${published} != ${expected} at first ${label} (${file})`,
      );
    }
  }
  return errors;
}

/**
 * Validates a parity-score.json document against the repository layout.
 * @param {object} doc parity-score.json body
 */
export function validateParityScoreDocument(doc, options = {}) {
  const errors = [];
  const rootDir = options.root ?? root;

  if (doc.schemaVersion !== 1) errors.push("schemaVersion must be 1");
  if (doc.route !== "three/tsl") errors.push('route must be "three/tsl"');
  if (doc.totalPublicBindings !== 819)
    errors.push("totalPublicBindings must be 819");
  if (doc.comparisonRevision !== comparisonRevision)
    errors.push("comparisonRevision must be " + comparisonRevision);

  const credited = doc.credited ?? {};
  const names = Object.keys(credited);
  const inventoryCredit = names.filter(
    (n) => credited[n].source === "inventory",
  ).length;
  const outsideCredit = names.filter(
    (n) => credited[n].source === "outside",
  ).length;

  if (inventoryCredit !== doc.inventoryCredit)
    errors.push("inventoryCredit disagrees with credited map");
  if (outsideCredit !== doc.outsideBehavioralCredit)
    errors.push("outsideBehavioralCredit disagrees with credited map");
  if (inventoryCredit + outsideCredit !== doc.creditedLowerBound)
    errors.push("creditedLowerBound must equal inventory + outside credits");

  if (names.length < RECORDED_CREDIT.tsl)
    errors.push(
      `The ledger lists ${names.length} of ${RECORDED_CREDIT.tsl} recorded credits`,
    );
  const compared = Object.keys(doc.publicSurface?.comparedOutsideTsl ?? {});
  if (compared.length < RECORDED_CREDIT.outsideTsl)
    errors.push(
      `The ledger lists ${compared.length} of ${RECORDED_CREDIT.outsideTsl} recorded non-TSL comparisons`,
    );

  for (const name of names) {
    const row = credited[name];
    if (!row?.evidence || typeof row.evidence !== "string")
      errors.push(`Missing evidence for ${name}`);
    else if (!existsSync(join(rootDir, row.evidence)))
      errors.push(`Missing evidence file for ${name}: ${row.evidence}`);
  }

  errors.push(
    ...publicSurfaceErrors(
      doc.publicSurface,
      credited,
      // A reviewed comparison may now state the r187 result without its name.
      (path, name, reviewed) =>
        /^packages\/[\w-]+\/tests\/[\w.-]+\.test\.[cm]?[jt]s$/.test(path) &&
        existsSync(join(rootDir, path)) &&
        (reviewed || readFileSync(join(rootDir, path), "utf8").includes(name)),
    ),
  );
  errors.push(...checkCurrentProseBound(doc.creditedLowerBound, rootDir));

  return { errors, inventoryCredit, outsideCredit, nameCount: names.length };
}

/** Compare current score against a baseline document (non-regression). */
export function compareParityScoreBaseline(current, baseline) {
  const errors = [];
  if (!baseline) return errors;
  if (current.creditedLowerBound < baseline.creditedLowerBound) {
    errors.push(
      `Credited lower bound regressed: ${current.creditedLowerBound} < ${baseline.creditedLowerBound}`,
    );
  }
  for (const name of Object.keys(
    baseline.publicSurface?.comparedOutsideTsl ?? {},
  ))
    if (!Object.hasOwn(current.publicSurface?.comparedOutsideTsl ?? {}, name))
      errors.push("Removed non-TSL comparison: " + name);
  for (const name of Object.keys(baseline.credited ?? {})) {
    if (!current.credited?.[name])
      errors.push(`Removed credited name: ${name}`);
  }
  return errors;
}
