// Runtime names only. This report deliberately keeps the same name on two
// different module paths in two rows. Build the workspace before running.
import { parseArgs } from "node:util";
import { readFileSync } from "node:fs";

const { values } = parseArgs({
  options: { json: { type: "boolean", default: false } },
});
const manifest = new URL("../../packages/fourjs/package.json", import.meta.url);
const pkg = JSON.parse(readFileSync(manifest, "utf8"));
const entry = (key) => new URL(pkg.exports[key].import, manifest);
const { threeAliases } = await import(entry("./compat/aliases"));
const paths = threeAliases(pkg.name);
const results = [];
for (const [specifier, replacement] of Object.entries(paths)) {
  const upstream = await import(specifier);
  const local = await import(entry("." + replacement.slice(pkg.name.length)));
  const names = Object.keys(upstream);
  const shared = names.filter((name) => Object.hasOwn(local, name));
  const missing = names.filter((name) => !Object.hasOwn(local, name));
  const extras = Object.keys(local).filter(
    (name) => !Object.hasOwn(upstream, name),
  );
  const mismatches = shared.filter(
    (name) => typeof local[name] !== typeof upstream[name],
  );
  results.push({
    specifier,
    upstream: names.length,
    shared,
    missing,
    extras,
    mismatches,
  });
}
if (values.json) console.log(JSON.stringify(results, null, 2));
else {
  console.log(
    "Runtime names by module. A shared name alone does not establish behavior.",
  );
  console.table(
    results.map(
      ({ specifier, upstream, shared, missing, extras, mismatches }) => ({
        specifier,
        upstream,
        shared: shared.length,
        missing: missing.length,
        extras: extras.length,
        typeDifferences: mismatches.length,
      }),
    ),
  );
}
