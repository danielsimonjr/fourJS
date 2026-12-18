// Run after build. Inventory runtime names separately from behavioral fixtures.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import * as babylon from "@babylonjs/core";
import * as native from "fourJS";

const { values } = parseArgs({
  options: { write: { type: "boolean" }, json: { type: "boolean" } },
});
const root = new URL(import.meta.resolve("@babylonjs/core"));
const read = (url) => readFileSync(url, "utf8");
const { version } = JSON.parse(read(new URL("package.json", root)));
const reference = new Map(Object.entries(babylon));
const origins = new Map();
for (const [, route] of read(root).matchAll(/^export \* from "\.\/(.+?)";/gm)) {
  const exports = await import(new URL(route, root));
  for (const name of Object.keys(exports)) {
    if (reference.has(name) && Object.is(reference.get(name), exports[name])) {
      if (!origins.has(name)) origins.set(name, []);
      origins.get(name).push(route);
    }
  }
}

const routes = [
  ["fourJS", native],
  ...Object.entries(native)
    .filter(([, value]) => value?.[Symbol.toStringTag] === "Module")
    .map(([key, value]) => ["fourJS." + key, value]),
];
// Inspect descriptors without invoking accessors or constructing engine objects.
function ownMethods(value) {
  if (!value || (typeof value !== "object" && typeof value !== "function"))
    return [];
  return Object.entries(Object.getOwnPropertyDescriptors(value))
    .filter(
      ([name, descriptor]) =>
        name !== "constructor" && typeof descriptor.value === "function",
    )
    .map(([name]) => name)
    .sort(compare);
}
function compare(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}
const rows = Array.from(reference, ([name, value]) => {
  const modules = origins.get(name);
  assert.ok(modules, "Review new root export " + name);
  const candidates = routes
    .filter(([, api]) => Object.hasOwn(api, name))
    .map(([route]) => route);
  const methods =
    typeof value === "function" ? ownMethods(value.prototype) : [];
  return { name, modules, candidates, methods };
});
// Assign shared exports once, in upstream barrel order. Keep all origins in --json.
const counts = {};
for (const {
  modules: [first],
} of rows)
  counts[first] = (counts[first] ?? 0) + 1;
const ledger = {
  package: "@babylonjs/core",
  version,
  total: rows.length,
  ownPrototypeMethods: rows.reduce(
    (total, row) => total + row.methods.length,
    0,
  ),
  surfaceSha256: createHash("sha256")
    .update(
      JSON.stringify(
        rows.map(({ name, modules, methods }) => [name, modules, methods]),
      ),
    )
    .digest("hex"),
  firstExport: Object.fromEntries(
    Object.entries(counts).sort(([a], [b]) => compare(a, b)),
  ),
};
const file = new URL("../docs/babylon-surface.json", import.meta.url);
if (values.write) writeFileSync(file, JSON.stringify(ledger, null, 2) + "\n");
else
  assert.deepEqual(
    ledger,
    JSON.parse(read(file)),
    "Babylon.js inventory changed. Inspect the pinned dependency and review --write.",
  );
console.log(
  values.json
    ? JSON.stringify(rows, null, 2)
    : version +
        " · " +
        rows.length +
        " exports · " +
        rows.filter((row) => row.candidates.length).length +
        " spelling matches",
);
