import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { findApi, formatMatches } from "./find-api.mjs";

function testWorkspace(t) {
  const root = mkdtempSync(join(tmpdir(), "fourjs-api-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (path, contents) => {
    const file = join(root, "packages", path);
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, contents);
  };
  for (const name of ["core", "fourjs"]) {
    const entries = { ".": { import: "./dist/index.js" } };
    if (name === "fourjs") entries["./facade"] = { import: "./dist/facade.js" };
    write(
      name + "/package.json",
      JSON.stringify({
        name: name === "core" ? "@fourjs/core" : "fourJS",
        exports: entries,
      }),
    );
  }
  write("core/src/index.ts", 'export * from "./source.js";');
  write(
    "core/src/source.ts",
    [
      'throw new Error("must not execute source");',
      "export class Mesh {}",
      "export interface Settings {}",
      "class Internal {}",
    ].join("\n"),
  );
  write("fourjs/src/index.ts", 'export * from "./exports/widgets.js";');
  write(
    "fourjs/src/exports/widgets.ts",
    'export {Mesh as Panel, type Mesh as PanelType, Settings} from "@fourjs/core";',
  );
  write("fourjs/src/facade.ts", "export class Mesh {}");
  return root;
}

test("follow cross-package re-exports and distinguish a class from its type-only alias without a build", (t) => {
  const root = testWorkspace(t);
  const expected = {
    owner: "core",
    path: "packages/core/src/source.ts",
    line: 2,
    route: "fourJS",
    published: "@danielsimonjr/fourjs",
  };
  assert.deepEqual(findApi("Panel", root), [{ ...expected, typeOnly: false }]);
  const type = findApi("PanelType", root);
  assert.deepEqual(type, [{ ...expected, typeOnly: true }]);
  const printed = formatMatches("PanelType", type);
  assert.match(printed, /import type \{ PanelType \} from "fourJS"/);
  assert.match(printed, /bun run test --package=core/);
  assert.match(printed, /packages\/core\/README\.md/);
  assert.match(printed, /packages\/core\/tests\//);
  const interfaces = findApi("Settings", root);
  assert.deepEqual(
    interfaces.map((m) => [m.route, m.typeOnly, m.line]),
    [
      ["@fourjs/core", true, 3],
      ["fourJS", true, 3],
    ],
  );
});

test("keep conflicting names on different paths and skip private declarations", (t) => {
  const root = testWorkspace(t);
  const matches = findApi("Mesh", root);
  assert.deepEqual(
    matches.map((m) => [m.path, m.route, m.published]),
    [
      [
        "packages/core/src/source.ts",
        "@fourjs/core",
        "@danielsimonjr/fourjs-core",
      ],
      [
        "packages/fourjs/src/facade.ts",
        "fourJS/facade",
        "@danielsimonjr/fourjs/facade",
      ],
    ],
  );
  assert.deepEqual(findApi("Internal", root), []);
  assert.deepEqual(findApi("mesh", root), []);
});

test("report broken source mappings instead of silently losing routes", (t) => {
  const root = testWorkspace(t);
  rmSync(join(root, "packages/fourjs/src/facade.ts"));
  assert.throws(
    () => findApi("Mesh", root),
    /Missing source module for fourJS\/facade/,
  );
});

test("respect type-only star re-exports of a runtime class", (t) => {
  const root = testWorkspace(t);
  writeFileSync(
    join(root, "packages/fourjs/src/facade.ts"),
    'export type * from "@fourjs/core";',
  );
  assert.deepEqual(
    findApi("Mesh", root).map(({ route, typeOnly }) => [route, typeOnly]),
    [
      ["@fourjs/core", false],
      ["fourJS/facade", true],
    ],
  );
});

test("follow types in shipped declarations outside src", (t) => {
  const root = testWorkspace(t);
  const dir = join(root, "packages/core");
  const manifest = join(dir, "package.json");
  const pkg = JSON.parse(readFileSync(manifest, "utf8"));
  writeFileSync(manifest, JSON.stringify({ ...pkg, files: ["types"] }));
  mkdirSync(join(dir, "types"));
  writeFileSync(join(dir, "types/dom.d.ts"), "export interface View {}");
  writeFileSync(
    join(dir, "src/index.ts"),
    'export type * from "../types/dom.js";',
  );
  const [view] = findApi("View", root);
  assert.equal(view.owner, "core");
  assert.equal(view.path, "packages/core/types/dom.d.ts");
  assert.equal(view.typeOnly, true);
});
