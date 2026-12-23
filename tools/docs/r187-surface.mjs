// Read the recorded Three.js r187 public surface. No upstream package is loaded.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

/** SHA-256 of the record written by record-three-surface.mjs. */
const RECORDED_SHA256 =
  "1cf33665feca56bc395e5ebcded8a2445e7b5c8a2485f378b140ef03228b6fad";

/** Digest the data itself, so reformatting the file has no effect. */
export function surfaceDigest(data) {
  return createHash("sha256").update(JSON.stringify(data)).digest("hex");
}

/** Reject a record that differs from the one taken from the r187 package. */
export function readSurface(text, expected = RECORDED_SHA256) {
  const data = JSON.parse(text);
  if (surfaceDigest(data) !== expected)
    throw new Error(
      "tools/docs/r187-surface.json differs from the recorded three 0.187.0 surface",
    );
  return data;
}

/** The checked record: exports, classes, TSL inventories and add-ons. */
export const surface = readSurface(
  readFileSync(new URL("./r187-surface.json", import.meta.url), "utf8"),
);

/** Split a space-separated list of recorded names. */
export const words = (list) => (list ? list.split(" ") : []);

/** Sorted exports of each package entry point, as name to `typeof` value. */
export const routes = Object.fromEntries(
  Object.entries(surface.exports).map(([route, types]) => [
    route,
    new Map(
      Object.entries(types)
        .flatMap(([type, names]) => words(names).map((name) => [name, type]))
        .sort(([a], [b]) => (a < b ? -1 : 1)),
    ),
  ]),
);

/** Whether two entry points export the same value under a name. */
export function sameBinding(name, a, b) {
  if (!routes[a].has(name) || !routes[b].has(name)) return false;
  const groups = surface.differentBindings[name];
  return !groups || groups[a] === groups[b];
}
