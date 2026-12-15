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

/** Partition the original 4,508 methods. No inference about equivalence from names. */
export function reviewMethods(inventory) {
  const original = new Set(initial.recognized);
  const rows = [];
  const families = {};
  for (const owner of Object.values(inventory.classes)) {
    const family = owner.sourceFile.split("/")[0];
    const counts = (families[family] ??= {
      initial: 0,
      direct: 0,
      remaining: 0,
    });
    for (const key of owner.ownMethods) {
      if (original.has(key)) continue;
      const { sites } = inventory.ownMethods[key];
      const state = sites.length ? "direct" : "remaining";
      counts.initial++;
      counts[state]++;
      rows.push({ key, source: owner.sourceFile, state, sites });
    }
  }
  return {
    baseline: initial.revision,
    revision: inventory.fourJS,
    families,
    rows,
  };
}
