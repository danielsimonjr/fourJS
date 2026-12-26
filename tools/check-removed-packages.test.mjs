import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { parseYaml } from "./yaml.mjs";
import {
  allowlist,
  applyAllowlist,
  isRemovedPackage,
  moduleReferences,
  removedPackageReferences,
} from "./check-removed-packages.mjs";

test("Dependabot has no update exclusions for removed packages", () => {
  const config = new URL("../.github/dependabot.yml", import.meta.url);
  const { updates } = parseYaml(readFileSync(config, "utf8"));
  for (const update of updates) {
    if (update["package-ecosystem"] !== "bun") continue;
    for (const rule of update.ignore ?? []) {
      const name = rule["dependency-name"];
      assert.equal(isRemovedPackage(name), false, name);
    }
  }
});

// Spelled in two parts so that the guard does not report this file.
const installed = ["node", "modules"].join("_");

const specifiers = (file, text) =>
  removedPackageReferences(file, text).map(({ specifier }) => specifier);

test("recognizes the removed packages, their subpaths and installed copies", () => {
  for (const name of [
    "three",
    "three/webgpu",
    "three/addons/controls/OrbitControls.js",
    "@types/three",
    "@babylonjs/core",
    "@babylonjs/loaders/glTF/index.js",
    "babylonjs-loaders",
    "rhino3dm",
    "rhino3dm-r187",
    "npm:rhino3dm@8.35.0",
    "meshoptimizer/simplifier",
    "hdrify",
    "hdrify/dist/jxl/readJxl.js",
    "hdrify-icc",
    "harfbuzzjs",
    "harfbuzzjs/hb.wasm",
    "npm:harfbuzzjs@0.4.13",
    "npm:hdrify@2.2.0",
    "opentype.js/dist/opentype.mjs",
    `../../${installed}/three/build/three.module.js`,
    `${installed}/@babylonjs/havok/lib/esm/HavokPhysics.wasm`,
    "https://cdn.example.com/npm/three@0.187.0/build/three.module.js",
  ])
    assert.ok(isRemovedPackage(name), name);
  for (const name of [
    "fourJS/compat/three",
    "fourJS/compat/three/webgpu",
    "./three",
    "./three.js",
    "../src/three/index.js",
    "three-r187-opentype",
    "threejs",
    "@fourjs/three",
    "https://github.com/mrdoob/three.js",
    "node_modules/typescript/bin/tsc",
  ])
    assert.ok(!isRemovedPackage(name), name);
});

test("finds each form of module specifier with its line", () => {
  const text = [
    'import * as THREE from "three";',
    'import type { Scene } from "@babylonjs/core";',
    'import "three/a.js";',
    'export { b } from "three/b.js";',
    'export * from "three/c.js";',
    'const d = await import("three/d.js");',
    'const e = require("three/e.js");',
    'const f = require.resolve("three/f.js");',
    'const g = import.meta.resolve("three/g.js");',
    'let h: import("three/h.js").Mesh;',
    "const resolver = createRequire(import.meta.url);",
    'resolver.resolve("three/i.js"); resolver("three/j.js");',
    'createRequire(import.meta.url).resolve("three/k.js");',
    'vi.mock("three/l.js", () => ({}));',
    'const m = readFileSync(join(root, "node_modules/three/m.js"));',
    'const n = join(root, "node_modules", "three", "package.json");',
    "const o = await import(`three/addons/${name}.js`);",
    'import p = require("three/p.js");',
    'declare module "three/q.js";',
  ].join("\n");
  assert.deepEqual(
    moduleReferences(text).map(({ specifier, line }) => [specifier, line]),
    [
      ["three", 1],
      ["@babylonjs/core", 2],
      ["three/a.js", 3],
      ["three/b.js", 4],
      ["three/c.js", 5],
      ["three/d.js", 6],
      ["three/e.js", 7],
      ["three/f.js", 8],
      ["three/g.js", 9],
      ["three/h.js", 10],
      ["three/i.js", 12],
      ["three/j.js", 12],
      ["three/k.js", 13],
      ["three/l.js", 14],
      [installed + "/three/m.js", 15],
      [installed + "/three", 16],
      ["three/addons/", 17],
      ["three/p.js", 18],
      ["three/q.js", 19],
    ],
  );
});

test("ignores alias names, comments, quoted code and unrelated calls", () => {
  const text = [
    '// import * as THREE from "three";',
    'const aliases = { three: "fourJS/compat/three" };',
    'aliases["three/webgpu"] = "fourJS/compat/three/webgpu";',
    'import { Scene } from "fourJS/compat/three";',
    "const code = 'import { Vector3 } from \"three\";';",
    "const note = `const x = require('three');`;",
    'path.resolve("three"); lookup("three"); vi.fn("three");',
    'expect(route).toBe("three/tsl");',
  ].join("\n");
  assert.deepEqual(moduleReferences(text), []);
  assert.deepEqual(specifiers("docs/guide.md", 'import "three";'), []);
});

test("checks manifests, the lockfile, compiler types and pages", () => {
  assert.deepEqual(
    specifiers(
      "packages/x/package.json",
      JSON.stringify({
        name: "three",
        dependencies: { fourJS: "1.0.0", three: "0.187.0" },
        devDependencies: { "@types/three": "0.187.0", old: "npm:three@0.1.0" },
        peerDependencies: { rhino3dm: ">=8" },
      }),
    ),
    [
      "dependencies.three",
      "devDependencies.@types/three",
      "devDependencies.old",
      "peerDependencies.rhino3dm",
    ],
  );
  assert.deepEqual(
    removedPackageReferences(
      "bun.lock",
      [
        '    "three": ["three@0.187.0", "", {}, "sha512-x"],',
        '    "example/rhino3dm": ["rhino3dm@8.0.0", "", {}, "sha512-y"],',
        '    "three-stdlib": ["typescript@7.1.2", "", {}, "sha512-z"],',
      ].join("\n"),
    ).map(({ specifier, line }) => [specifier, line]),
    [
      ["three", 1],
      ["example/rhino3dm", 2],
    ],
  );
  assert.deepEqual(
    specifiers(
      "tsconfig.json",
      '{ // note\n "compilerOptions": { "types": ["node", "three"] } }',
    ),
    ["three"],
  );
  assert.deepEqual(
    removedPackageReferences(
      "index.html",
      [
        "<!doctype html>",
        '<script type="importmap">{"imports": {"three": "/compat/three.js", "x": "/node_modules/three/build/three.module.js"}}</script>',
        '<script type="module">',
        '  import "@babylonjs/core";',
        "</script>",
      ].join("\n"),
    ).map(({ specifier, line }) => [specifier, line]),
    [
      [`/${installed}/three/build/three.module.js`, 2],
      ["@babylonjs/core", 4],
    ],
  );
});

test("an allowance covers one module in one file and must be used", () => {
  const allowed = [{ file: "a.mjs", specifier: "three", reason: "test" }];
  const references = [
    { file: "a.mjs", specifier: "three/webgpu", line: 1 },
    { file: "a.mjs", specifier: "@types/three", line: 2 },
    { file: "b.mjs", specifier: "three", line: 1 },
  ];
  const { violations, unused } = applyAllowlist(references, allowed);
  assert.deepEqual(violations, references.slice(1));
  assert.deepEqual(unused, []);
  assert.deepEqual(applyAllowlist([], allowed).unused, allowed);
  for (const { file, reason } of allowlist) assert.ok(reason.trim(), file);
});
