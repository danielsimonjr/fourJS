// Compare method identities, not just totals. Two methods with the same spelling
// on different entry points or classes need independent evidence.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const initial = JSON.parse(
  readFileSync(new URL("./r187-method-baseline.json", import.meta.url), "utf8"),
);

/** Pin the original 501 calls even if new tests compensate in the same family. */
export function methodIdentityErrors(ownMethods, baseline = initial) {
  const errors = [];
  const digest = createHash("sha256")
    .update(Object.keys(ownMethods).sort().join("\n"))
    .digest("hex");
  if (digest !== baseline.catalogue)
    errors.push("The set of r187 method identities changed");
  const original = new Set(baseline.recognized);
  if (original.size !== 501 || original.size !== baseline.recognized.length)
    errors.push("Expected 501 distinct baseline calls");
  for (const key of original) {
    if (!ownMethods[key]?.sites.length)
      errors.push("Missing original method call: " + key);
  }
  return errors;
}

const swizzleFixture = "packages/materials/tests/r187-swizzle-methods.test.mjs";

/** Partition the original 4,508 methods. No inference about equivalence from names. */
export function reviewMethods(inventory, candidates = [], evidence = {}) {
  const recorded = new Map();
  const files = new Set(candidates);
  for (const type of ["dynamic", "indirect"]) {
    for (const [file, owners] of Object.entries(evidence[type] ?? {})) {
      if (!files.has(file))
        throw new Error("Missing r187 comparison fixture: " + file);
      for (const [owner, names] of Object.entries(owners)) {
        for (const name of names.split(" ")) {
          const key = owner + name;
          if (!Object.hasOwn(inventory.ownMethods, key))
            throw new Error("Unknown r187 method: " + key);
          if (recorded.has(key))
            throw new Error("Repeated r187 evidence: " + key);
          recorded.set(key, { type, file });
        }
      }
    }
  }
  const original = new Set(initial.recognized);
  const compareSwizzles = candidates.includes(swizzleFixture);
  const rows = [];
  const families = {};
  for (const owner of Object.values(inventory.classes)) {
    const family = owner.sourceFile.split("/")[0];
    const counts = (families[family] ??= {
      initial: 0,
      direct: 0,
      dynamic: 0,
      indirect: 0,
      remaining: 0,
    });
    for (const key of owner.ownMethods) {
      if (original.has(key)) continue;
      const { sites } = inventory.ownMethods[key];
      // This test enumerates the original methods on Node.prototype. A direct
      // site wins if the same method is ever exercised both ways.
      const observation = recorded.get(key);
      const fixture =
        compareSwizzles &&
        /^three\/webgpu:Node#(?:flip|set)(?:[XYZW]{1,4}|[RGBA]{1,4}|[STPQ]{1,4})$/.test(
          key,
        )
          ? swizzleFixture
          : observation?.file;
      const state = sites.length
        ? "direct"
        : (observation?.type ?? (fixture ? "dynamic" : "remaining"));
      counts.initial++;
      counts[state]++;
      rows.push({
        key,
        source: owner.sourceFile,
        state,
        sites,
        fixture,
        reason: state === "remaining" ? evidence.remaining?.[key] : undefined,
      });
    }
  }
  return {
    baseline: initial.revision,
    revision: inventory.fourJS,
    families,
    rows,
  };
}

/**
 * Check the recorded calls without Git or three. Every cited test must still
 * exist, or its recorded results must have moved to another test, because the
 * record is the only evidence of the calls it once made.
 * @param {object} record parsed r187-method-calls.json
 * @param {object} fixtures parsed r187-method-fixtures.json
 * @param {(path: string) => boolean} fileExists
 */
export function methodEvidenceErrors(record, fixtures, fileExists) {
  const errors = [];
  const called = Object.keys(record.calls ?? {});
  const observed = Object.keys({ ...fixtures.dynamic, ...fixtures.indirect });
  if (!called.length) errors.push("No recorded r187 method calls");
  if (!observed.length) errors.push("No recorded r187 method fixtures");
  // A helper that only built the r187 side goes away with the live comparison.
  // `moved` names the test that holds its recorded result.
  const moved = fixtures.moved ?? {};
  const cited = new Set([...called, ...observed]);
  for (const file of cited)
    if (!fileExists(moved[file] ?? file))
      errors.push("Missing r187 comparison fixture: " + (moved[file] ?? file));
  for (const file of Object.keys(moved))
    if (!cited.has(file) || fileExists(file))
      errors.push("Obsolete r187 fixture move: " + file);
  return errors;
}

/** Require an explanation for each outstanding method and retire stale explanations. */
export function methodReasonErrors(review, reasons = {}) {
  const missing = new Set(
    review.rows
      .filter((row) => row.state === "remaining")
      .map((row) => row.key),
  );
  const errors = [];
  for (const key of missing) {
    if (typeof reasons[key] !== "string" || !reasons[key].trim())
      errors.push("Missing r187 method disposition: " + key);
  }
  for (const key of Object.keys(reasons)) {
    if (!missing.has(key))
      errors.push("Obsolete r187 method disposition: " + key);
  }
  return errors;
}
