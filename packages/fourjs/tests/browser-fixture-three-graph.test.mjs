import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";
import { strippedOfComments } from "../../../tools/strip-comments.mjs";

/**
 * One three.js module graph in every browser fixture (#1486).
 *
 * `three/tsl` and `three/webgpu` both resolve to `build/three.tsl.js` /
 * `build/three.webgpu.js`, which re-export one copy of three's node core. The
 * `three/src/*` subpath resolves to the raw sources instead, so a fixture that
 * imports a node class from `three/src` next to `three/tsl` loads a second
 * copy of that core: `tsl.RenderOutputNode === src.RenderOutputNode` is false,
 * and building both graphs in one page hit `RangeError: Maximum call stack
 * size exceeded` on the #1428 pixel-ratio-2 row (found on PR #1485). The worst
 * failure mode is silent, not loud: the r187 reference renders black or takes
 * the other copy's defaults, and a comparison that only looks at the fourJS
 * picture keeps passing.
 *
 * The guard reads the fixture sources, not a renderer. A file that imports
 * `three/src/` and also imports `three/tsl` or `three/webgpu` fails, except
 * for the one allowlisted specifier below. Comments are stripped first,
 * because several fixtures cite `three/src` paths in prose and a commented-out
 * import never loads anything.
 */

const FIXTURES = new URL("../../../tests/browser/fixtures/", import.meta.url);

/**
 * The only accepted `three/src` import: a plain constants module with no
 * imports of its own, so it does not pull a second node core into the page.
 * `storage-image-page.mjs` needs `NodeAccess` and `three/tsl` does not
 * re-export it. The allowlist is one (file, specifier) pair: a second file
 * using the specifier fails, and so does any other `three/src` import in the
 * allowlisted file.
 */
const ALLOWED = [
  {
    file: "storage-image-page.mjs",
    specifier: "three/src/nodes/core/constants.js",
    reason:
      "NodeAccess is not re-exported by three/tsl and constants.js has no imports",
  },
];

it("states a reason for every allowlist entry", () => {
  expect(ALLOWED.length).toBe(1);
  for (const entry of ALLOWED) expect(entry.reason.length).toBeGreaterThan(20);
});

const GRAPH_SPECIFIERS = new Set(["three/tsl", "three/webgpu"]);

/**
 * A clause with nothing but type entries (`{ type A, type B }`) is erased by
 * the compiler and loads no module at all, so it cannot start a second graph.
 * A clause that also binds one value is a runtime import.
 *
 * @param {string} clause The text between `import` and `from`.
 * @returns {boolean} Whether the import is erased at build time.
 */
function isTypeOnlyClause(clause) {
  const trimmed = clause.trim();
  if (/^type\s/.test(trimmed)) return true;
  if (!trimmed.startsWith("{")) return false;
  const body = trimmed.slice(1, trimmed.lastIndexOf("}")),
    entries = body
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean);
  return entries.length > 0 && entries.every((entry) => /^type\s/.test(entry));
}

/**
 * Every module specifier a source loads at runtime: static imports that bind a
 * value, side-effect imports, and dynamic imports. Type-only imports are
 * dropped because they emit nothing.
 *
 * @param {string} source Fixture source text.
 * @returns {string[]} Runtime module specifiers, in source order.
 */
function specifiersOf(source) {
  const code = strippedOfComments(source),
    found = [];
  // `[^;]*?` spans newlines, so a multi-line named import is one clause, and it
  // stops at the first `;` so an unterminated tail cannot swallow the next line.
  for (const match of code.matchAll(
    /\bimport\s+([^;]*?)\bfrom\s*["']([^"']+)["']/g,
  ))
    if (!isTypeOnlyClause(match[1])) found.push(match[2]);
  for (const pattern of [
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
    /\bimport\s+["']([^"']+)["']/g,
  ])
    for (const match of code.matchAll(pattern)) found.push(match[1]);
  return found;
}

const isThreeSource = (specifier) =>
  specifier === "three/src" || specifier.startsWith("three/src/");

/**
 * The `three/src` specifiers that break the one-graph rule, given a file name
 * and its source. An empty array means the file is clean.
 *
 * @param {string} file Fixture file name, for the allowlist.
 * @param {string} source Fixture source text.
 * @returns {string[]} Offending specifiers.
 */
export function secondGraphImports(file, source) {
  const specifiers = specifiersOf(source),
    graph = specifiers.filter((specifier) => GRAPH_SPECIFIERS.has(specifier)),
    sources = specifiers.filter(isThreeSource);
  if (graph.length === 0) return [];
  return sources.filter(
    (specifier) =>
      !ALLOWED.some(
        (entry) => entry.file === file && entry.specifier === specifier,
      ),
  );
}

const fixtureFiles = readdirSync(FIXTURES)
  .filter((file) => /\.(?:ts|mts|js|mjs)$/.test(file))
  .sort();

const read = (file) => readFileSync(new URL(file, FIXTURES), "utf8");

it("keeps every browser fixture on one three.js module graph", () => {
  expect(fixtureFiles.length).toBeGreaterThan(400);
  const failures = [];
  for (const file of fixtureFiles) {
    const source = read(file),
      offending = secondGraphImports(file, source);
    if (offending.length > 0) failures.push(`${file}: ${offending.join(", ")}`);
  }
  expect(failures, "a fixture imports three/src beside three/tsl").toEqual([]);
});

it("imports the screen-coordinate page's r187 nodes from three/tsl", () => {
  const source = read("screen-coordinate-page.ts");
  expect(source).not.toContain("three/src");
  for (const name of ["RenderOutputNode", "ScreenNode"])
    expect(source, `${name} comes from three/tsl`).toMatch(
      new RegExp(`^\\s*${name},$`, "m"),
    );
});

it("allows the storage-image constants import only where it is named", () => {
  const [entry] = ALLOWED,
    source = read(entry.file);
  expect(secondGraphImports(entry.file, source)).toEqual([]);
  expect(specifiersOf(source)).toContain(entry.specifier);
  // The reason is a fact about the pinned package, not a claim: a module that
  // grew its own imports would restore the second graph and must fail here.
  const module = readFileSync(
    new URL(`../../../node_modules/${entry.specifier}`, import.meta.url),
    "utf8",
  );
  expect(specifiersOf(module)).toEqual([]);
  // ... and the allowlist is not a licence for the same specifier elsewhere.
  expect(
    secondGraphImports(
      "another-page.mjs",
      `import * as T from "three/webgpu";\nimport { NodeAccess } from "${entry.specifier}";\n`,
    ),
  ).toEqual([entry.specifier]);
});

it("fails a synthetic fixture that loads three/src beside three/tsl", () => {
  const offending = [
    'import { Fn, vec4 } from "three/tsl";',
    'import ScreenNode from "three/src/nodes/display/ScreenNode.js";',
  ].join("\n");
  expect(secondGraphImports("synthetic-page.ts", offending)).toEqual([
    "three/src/nodes/display/ScreenNode.js",
  ]);
  // The same import next to `three/webgpu` is the same second graph.
  expect(
    secondGraphImports(
      "synthetic-page.mjs",
      'import * as T from "three/webgpu";\nimport "three/src/nodes/display/ScreenNode.js";',
    ),
  ).toEqual(["three/src/nodes/display/ScreenNode.js"]);
  // A side-effect and a dynamic import load the graph too.
  expect(
    secondGraphImports(
      "synthetic-page.ts",
      'import { vec4 } from "three/tsl";\nawait import("three/src/nodes/display/RenderOutputNode.js");',
    ),
  ).toEqual(["three/src/nodes/display/RenderOutputNode.js"]);
});

it("passes fixtures that use one graph, or cite three/src only in prose", () => {
  expect(
    secondGraphImports(
      "clean-page.ts",
      'import { vec4 } from "three/tsl";\nimport { Mesh } from "three";',
    ),
  ).toEqual([]);
  // #1485's fixture documents the `three/src` path it must not import.
  expect(
    secondGraphImports(
      "prose-page.mjs",
      'import { vec4 } from "three/tsl";\n// comes from three/src/nodes/display/ScreenNode.js\n/* import X from "three/src/nodes/display/ScreenNode.js"; */\n',
    ),
  ).toEqual([]);
  // A package test may import three/src; it has no TSL graph of its own.
  expect(
    secondGraphImports(
      "host-test.mjs",
      'import ScreenNode from "three/src/nodes/display/ScreenNode.js";',
    ),
  ).toEqual([]);
  // A type-only import is erased at build and loads no module, on either side.
  expect(
    secondGraphImports(
      "typed-page.ts",
      'import { vec4 } from "three/tsl";\nimport type { ScreenNode } from "three/src/nodes/display/ScreenNode.js";\nimport { type RenderOutputNode } from "three/src/nodes/display/RenderOutputNode.js";',
    ),
  ).toEqual([]);
  // A mixed clause binds a value, so it is a real import.
  expect(
    secondGraphImports(
      "mixed-page.ts",
      'import { vec4 } from "three/tsl";\nimport ScreenNode, { type RenderOutputNode } from "three/src/nodes/display/ScreenNode.js";',
    ),
  ).toEqual(["three/src/nodes/display/ScreenNode.js"]);
});
