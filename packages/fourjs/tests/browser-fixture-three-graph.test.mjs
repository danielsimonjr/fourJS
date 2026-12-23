import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";
import { blankedComments } from "../../../tools/strip-comments.mjs";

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
 * for the one allowlisted specifier below. Comments and string bodies are
 * blanked first ({@link blankedComments}), because several fixtures cite
 * `three/src` paths in prose and a `//` or `/*` inside a string must not hide
 * a real import on the next clause. String bodies stay readable so specifiers
 * inside quotes are not erased.
 */

const FIXTURES = new URL("../../../tests/browser/fixtures/", import.meta.url);

/**
 * The only accepted `three/src` import: a plain constants module with no
 * imports of its own, so it does not pull a second node core into the page.
 * `storage-image-page.mjs` needs `NodeAccess` and `three/tsl` does not
 * re-export it. The allowlist is one (relative-path, specifier) pair from the fixtures
 * root: a second file using the specifier fails, a nested file that only
 * shares the basename fails, and so does any other `three/src` import in the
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
 * Whether an `export … from` clause is erased at build time (type-only).
 *
 * @param {string} clause The text between `export` and `from`.
 * @returns {boolean} Whether the re-export is erased at build time.
 */
function isTypeOnlyExportClause(clause) {
  const trimmed = clause.trim();
  if (/^type\s/.test(trimmed)) return true;
  if (trimmed === "*" || trimmed.startsWith("* as ")) return false;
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
 * value, side-effect imports, re-exports, and dynamic imports. Type-only
 * imports and re-exports are dropped because they emit nothing.
 *
 * Known limit: a dynamic specifier built by concatenation, such as
 * `import("three/src/" + "nodes/display/ScreenNode.js")`, is not resolved.
 *
 * @param {string} source Fixture source text.
 * @returns {string[]} Runtime module specifiers, in source order.
 */
function specifiersOf(source) {
  const code = blankedComments(source),
    found = [];
  // `[^;]*?` spans newlines, so a multi-line named import is one clause, and it
  // stops at the first `;` so an unterminated tail cannot swallow the next line.
  for (const match of code.matchAll(
    /\bimport\s+([^;]*?)\bfrom\s*["']([^"']+)["']/g,
  ))
    if (!isTypeOnlyClause(match[1])) found.push(match[2]);
  for (const match of code.matchAll(
    /\bexport\s+([^;]*?)\bfrom\s*["']([^"']+)["']/g,
  ))
    if (!isTypeOnlyExportClause(match[1])) found.push(match[2]);
  for (const pattern of [
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
    /\bimport\s*\(\s*`([^`${}]+)`\s*\)/g,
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
 * @param {string} file Path relative to `tests/browser/fixtures/`.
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

const fixtureFiles = readdirSync(FIXTURES, { recursive: true })
  .filter((file) => /\.(?:ts|mts|js|mjs)$/.test(file))
  .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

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
  // Basename matching would allow a nested copy of the same file name.
  expect(
    secondGraphImports(
      `nested/${entry.file}`,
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
  expect(
    secondGraphImports(
      "mixed-named-page.ts",
      'import { vec4 } from "three/tsl";\nimport { type RenderOutputNode, ScreenNode } from "three/src/nodes/display/ScreenNode.js";',
    ),
  ).toEqual(["three/src/nodes/display/ScreenNode.js"]);
});

// --- Challenger additions (#1486) -------------------------------------------
// Each `it` below states the behavior the guard must have; a failing one is a
// defect left in place for the fixer, not a flake.

it("catches a re-export statement that loads three/src beside the graph", () => {
  // `export ... from` binds the re-exported module at runtime exactly like an
  // import: the plan counts static imports, and this is one.
  expect(
    secondGraphImports(
      "reexport-page.ts",
      'import { vec4 } from "three/tsl";\nexport { ScreenNode } from "three/src/nodes/display/ScreenNode.js";',
    ),
  ).toEqual(["three/src/nodes/display/ScreenNode.js"]);
});

it("catches an `export * from` that loads three/src beside the graph", () => {
  expect(
    secondGraphImports(
      "reexport-star-page.mjs",
      'import * as T from "three/webgpu";\nexport * from "three/src/nodes/display/RenderOutputNode.js";',
    ),
  ).toEqual(["three/src/nodes/display/RenderOutputNode.js"]);
});

it("treats mixed export clauses as runtime loads and type-only exports as erased", () => {
  expect(
    secondGraphImports(
      "mixed-export-page.ts",
      'import { vec4 } from "three/tsl";\nexport { type ScreenNode, RenderOutputNode } from "three/src/nodes/display/RenderOutputNode.js";',
    ),
  ).toEqual(["three/src/nodes/display/RenderOutputNode.js"]);
  expect(
    secondGraphImports(
      "type-export-page.ts",
      'import { vec4 } from "three/tsl";\nexport type { ScreenNode } from "three/src/nodes/display/ScreenNode.js";\nexport { type RenderOutputNode } from "three/src/nodes/display/RenderOutputNode.js";',
    ),
  ).toEqual([]);
});

it("catches a dynamic import whose specifier sits in a template literal", () => {
  // A template literal without `${}` is a plain string; `import()` accepts it
  // and loads the module the same way a quoted one would.
  expect(
    secondGraphImports(
      "template-page.ts",
      'import { vec4 } from "three/tsl";\nawait import(`three/src/nodes/display/ScreenNode.js`);',
    ),
  ).toEqual(["three/src/nodes/display/ScreenNode.js"]);
});

it("does not let a `//` or `/*` inside a string hide a real import", () => {
  // The stripper spares `https://` and a `//` right after a quote, but a `//`
  // that starts mid-string strips the rest of the line, and a `/*` inside a
  // string pairs with the next `*/`, swallowing the lines between. An import
  // that really follows either must still be caught.
  expect(
    secondGraphImports(
      "string-hash-page.ts",
      'const marker = "a//b"; import { vec4 } from "three/tsl"; import ScreenNode from "three/src/nodes/display/ScreenNode.js";',
    ),
  ).toEqual(["three/src/nodes/display/ScreenNode.js"]);
  expect(
    secondGraphImports(
      "url-hash-page.ts",
      'const url = "https://example.com//path"; import { vec4 } from "three/tsl"; import ScreenNode from "three/src/nodes/display/ScreenNode.js";',
    ),
  ).toEqual(["three/src/nodes/display/ScreenNode.js"]);
  expect(
    secondGraphImports(
      "block-in-string-page.ts",
      'const note = "a/*b"; import { vec4 } from "three/tsl"; import ScreenNode from "three/src/nodes/display/ScreenNode.js"; /* tail */',
    ),
  ).toEqual(["three/src/nodes/display/ScreenNode.js"]);
});

it("scans every module fixture file, including any nested subfolder", () => {
  // `readdirSync(FIXTURES)` is top-level only; this pins the scanned set to
  // the full recursive set so a fixture subfolder cannot silently escape.
  const recursive = readdirSync(FIXTURES, { recursive: true })
    .filter((file) => /\.(?:ts|mts|js|mjs)$/.test(file))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  expect(fixtureFiles, "the guard must not skip nested fixtures").toEqual(
    recursive,
  );
  // The scan is not vacuous: the two files this packet turns on are in it.
  expect(fixtureFiles).toContain("screen-coordinate-page.ts");
  expect(fixtureFiles).toContain("storage-image-page.mjs");
  // Everything unscanned is a known non-module format (GLSL, and the JSON data
  // in recorded/), so a new fixture format fails here instead of escaping.
  const scanned = new Set(fixtureFiles),
    unscanned = readdirSync(FIXTURES, { recursive: true }).filter(
      (file) => /\.[a-z0-9]+$/i.test(file) && !scanned.has(file),
    );
  expect(
    unscanned.every((file) =>
      /^(?:[^\\/]+\.glsl|recorded[\\/][^\\/]+\.json)$/.test(file),
    ),
    `unscanned non-module fixtures: ${unscanned.join(", ")}`,
  ).toBe(true);
});

it("leaves three/src beside bare three or three/addons to the plan's scope", () => {
  // build/three.module.js and the addons bundle do not carry the node core
  // (`ScreenNode` is not an export of bare `three`), so a three/src node
  // import beside them starts the only node core, not a second one. The plan
  // scopes the guard to the `three/tsl` / `three/webgpu` entry points.
  expect(
    secondGraphImports(
      "bare-page.ts",
      'import { Mesh } from "three";\nimport ScreenNode from "three/src/nodes/display/ScreenNode.js";',
    ),
  ).toEqual([]);
  expect(
    secondGraphImports(
      "addons-page.ts",
      'import { OrbitControls } from "three/addons/controls/OrbitControls.js";\nimport ScreenNode from "three/src/nodes/display/ScreenNode.js";',
    ),
  ).toEqual([]);
});

it("does not let the allowlisted file import a second three/src module", () => {
  const [entry] = ALLOWED;
  expect(
    secondGraphImports(
      entry.file,
      `import * as T from "three/webgpu";\nimport { NodeAccess } from "${entry.specifier}";\nimport { Node } from "three/src/nodes/core/Node.js";`,
    ),
  ).toEqual(["three/src/nodes/core/Node.js"]);
});
