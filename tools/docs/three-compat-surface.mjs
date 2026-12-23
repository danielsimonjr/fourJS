// Compare the built fourJS compatibility modules with the recorded r187 names.
// This report deliberately keeps the same name on two different module paths in
// two rows. Build the workspace before running. The record has no value types for
// add-ons, so type differences cover the three package entry points.
import { parseArgs } from "node:util";
import { readFileSync } from "node:fs";
import { routes, surface } from "./r187-surface.mjs";

const { values } = parseArgs({
  options: { json: { type: "boolean", default: false } },
});
const manifest = new URL("../../packages/fourjs/package.json", import.meta.url);
const pkg = JSON.parse(readFileSync(manifest, "utf8"));
const entry = (key) => new URL(pkg.exports[key].import, manifest);
const { threeAliases } = await import(entry("./compat/aliases"));
const paths = threeAliases(pkg.name);
/** Recorded names of a module, with their `typeof` value where known. */
function upstreamExports(specifier) {
  const addon = surface.addons[specifier.replace("three/addons/", "")];
  const names =
    routes[specifier] ??
    (addon && new Map(Object.keys(addon).map((name) => [name, undefined])));
  if (!names) throw new Error("No recorded r187 module: " + specifier);
  return names;
}
const results = [];
for (const [specifier, replacement] of Object.entries(paths)) {
  const upstream = upstreamExports(specifier);
  const local = await import(entry("." + replacement.slice(pkg.name.length)));
  const names = [...upstream.keys()];
  const shared = names.filter((name) => Object.hasOwn(local, name));
  const missing = names.filter((name) => !Object.hasOwn(local, name));
  const extras = Object.keys(local).filter((name) => !upstream.has(name));
  const mismatches = shared.filter(
    (name) => upstream.get(name) && typeof local[name] !== upstream.get(name),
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
