import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// `repo-tools check . --docs=docs/Architecture` fails on every document that has
// neither a `## Verification` section nor the opt-out marker. The generator writes
// reports that hold no verifiable claim, so each one has to carry the marker and a
// do-not-edit banner. A hand-added marker would vanish at the next `bun run graph`,
// so this test pins the generator itself.

const MARKER = "<!-- repo-map:no-verification -->";
const GENERATOR = join(
  dirname(fileURLToPath(import.meta.url)),
  "create-dependency-graph.ts",
);

/** A two-file workspace with one source file and one test file. */
function makeFixture() {
  const root = mkdtempSync(join(tmpdir(), "cdg-banner-"));
  const write = (rel, text) => {
    const file = join(root, rel);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  };
  write(
    "package.json",
    JSON.stringify({ name: "fx", private: true, workspaces: ["packages/*"] }),
  );
  write(
    "packages/a/package.json",
    JSON.stringify({
      name: "@fx/a",
      version: "1.0.0",
      type: "module",
      main: "src/index.ts",
      exports: { ".": "./src/index.ts" },
    }),
  );
  write(
    "packages/a/src/index.ts",
    'import { double } from "./util.js";\nexport function add(a: number, b: number): number {\n  return double(a) + b;\n}\n',
  );
  write(
    "packages/a/src/util.ts",
    "export function double(n: number): number {\n  return n * 2;\n}\n",
  );
  write(
    "packages/a/tests/index.test.ts",
    'import { add } from "../src/index.js";\nconsole.log(add(1, 2));\n',
  );
  return root;
}

function generate(root, extraArgs = []) {
  const run = spawnSync("bun", [GENERATOR, `--root=${root}`, ...extraArgs], {
    encoding: "utf8",
  });
  assert.equal(
    run.status,
    0,
    `the generator exited ${run.status}\n${run.stdout}\n${run.stderr}`,
  );
  const dir = join(root, "docs", "Architecture");
  return readdirSync(dir)
    .filter((name) => name.endsWith(".md"))
    .map((name) => ({ name, text: readFileSync(join(dir, name), "utf8") }));
}

function assertBanner({ name, text }) {
  const lines = text.split(/\r?\n/);
  assert.equal(lines[0], MARKER, `${name}: line 1 is the opt-out marker`);
  assert.match(
    lines[1],
    /^<!-- GENERATED FILE -- do not edit by hand\.$/,
    `${name}: line 2 opens the do-not-edit banner`,
  );
  assert.match(
    lines[2],
    /^ {5}Regenerate with `bun run graph[^`]*`\. -->$/,
    `${name}: line 3 names the regenerate command`,
  );
  assert.equal(lines[3], "", `${name}: a blank line ends the banner`);
  assert.match(lines[4], /^# /, `${name}: the title follows the banner`);
}

test("every markdown report the generator writes opens with the opt-out marker and a banner", () => {
  const root = makeFixture();
  try {
    const docs = generate(root);
    const names = docs.map((d) => d.name).sort();
    assert.deepEqual(names, [
      "DEPENDENCY_GRAPH.md",
      "FILE_INVENTORY.md",
      "duplicate-symbols.md",
      "unused-analysis.md",
    ]);
    docs.forEach(assertBanner);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the test coverage report carries the banner when --include-tests writes it", () => {
  const root = makeFixture();
  try {
    const docs = generate(root, ["--include-tests"]);
    const coverage = docs.find((d) => d.name === "TEST_COVERAGE.md");
    assert.ok(coverage, "--include-tests writes TEST_COVERAGE.md");
    assertBanner(coverage);
    assert.match(
      coverage.text.split(/\r?\n/)[2],
      /bun run graph --include-tests/,
      "TEST_COVERAGE.md names the flag that produces it",
    );
    docs.forEach(assertBanner);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("public surfaces follow nested barrels and retain public aliases only", (t) => {
  const root = makeFixture();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const src = join(root, "packages/a/src");
  mkdirSync(join(src, "nested"));
  writeFileSync(
    join(src, "index.ts"),
    [
      'export {double as twice} from "./util.js";',
      'export type {Shape as Form} from "./util.js";',
      'export * from "./nested/index.js";',
    ].join("\n"),
  );
  writeFileSync(
    join(src, "util.ts"),
    "export function double(n:number) { return 2*n; }\nexport interface Shape {}\n",
  );
  writeFileSync(join(src, "nested/index.ts"), "export const nested = true;");
  writeFileSync(
    join(root, "packages/a/tests/index.test.ts"),
    'import { twice } from "@fx/a";\ntwice(1);',
  );
  generate(root, ["--include-tests"]);
  const report = (name) =>
    JSON.parse(
      readFileSync(join(root, "docs/Architecture", name + ".json"), "utf8"),
    );
  const graph = report("dependency-graph");
  const entry = graph.modules["packages/a"]["packages/a/src/index.ts"];
  assert.deepEqual(entry.exports, ["twice", "Form"]);
  assert.deepEqual(
    entry.internalDependencies
      .filter((d) => d.file === "./util.js")
      .map((d) => d.imports),
    [["double"], ["Shape"]],
  );
  assert.deepEqual(report("package-export-surfaces").surfaces["packages/a"], [
    "Form",
    "nested",
    "twice",
  ]);
  assert.deepEqual(report("test-coverage").testedFiles, [
    "packages/a/src/index.ts",
    "packages/a/src/nested/index.ts",
    "packages/a/src/util.ts",
  ]);
});

test("inline type imports and re-exports do not cause runtime cycles", (t) => {
  const root = makeFixture();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const src = join(root, "packages/a/src");
  writeFileSync(
    join(src, "index.ts"),
    'import {type Shape, type Name} from "./util.js";\nexport { type Shape } from "./util.js";\nexport const add = (v:Shape):Name => v.name;',
  );
  writeFileSync(
    join(src, "util.ts"),
    'import {add} from "./index.js";\nexport type Name = string;\nexport interface Shape {name:Name}\nexport const getter = add;',
  );
  generate(root);
  const graph = JSON.parse(
    readFileSync(join(root, "docs/Architecture/dependency-graph.json"), "utf8"),
  );
  assert.equal(graph.statistics.runtimeCircularDeps, 0);
  assert.equal(graph.statistics.typeOnlyCircularDeps, 1);
  assert.equal(graph.statistics.totalTypeOnlyImports, 2);
});

test("unused analysis keeps a workspace index that directly declares its API", (t) => {
  const root = makeFixture();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(
    join(root, "packages/a/tests/index.test.ts"),
    'import {double} from "../src/util.js"; double(1);',
  );
  const docs = generate(root);
  assert.doesNotMatch(
    docs.find((d) => d.name === "unused-analysis.md").text,
    /packages\/a\/src\/index\.ts/,
  );
});

test("mixed bindings and side effects retain runtime edges alongside type imports", (t) => {
  const root = makeFixture();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const src = join(root, "packages/a/src");
  writeFileSync(
    join(src, "index.ts"),
    [
      'import {type Label} from "./util.js";',
      'import "./util.js";',
      'import {type Value, amount} from "./mixed.js";',
      "export const add = (n:Value):Label => String(n + amount);",
    ].join("\n"),
  );
  writeFileSync(
    join(src, "util.ts"),
    'import {add} from "./index.js";\nexport type Label = string;\nexport const getter = add;',
  );
  writeFileSync(
    join(src, "mixed.ts"),
    "export type Value = number; export const amount = 1;",
  );
  generate(root);
  const graph = JSON.parse(
    readFileSync(join(root, "docs/Architecture/dependency-graph.json"), "utf8"),
  );
  assert.equal(graph.statistics.runtimeCircularDeps, 1);
  assert.equal(graph.statistics.typeOnlyCircularDeps, 0);
  assert.equal(graph.statistics.totalTypeOnlyImports, 1);
});

test("workspace test coverage uses a renamed subpath and its package directory", (t) => {
  const root = makeFixture();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "libs/math/src"), { recursive: true });
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({ name: "fx", workspaces: ["packages/*", "libs/*"] }),
  );
  writeFileSync(
    join(root, "libs/math/package.json"),
    JSON.stringify({
      name: "@fx/math",
      exports: { "./helpers": "./dist/extra.js" },
    }),
  );
  writeFileSync(
    join(root, "libs/math/src/extra.ts"),
    "export const scale = 2;",
  );
  writeFileSync(
    join(root, "packages/a/tests/index.test.ts"),
    'import {scale} from "@fx/math/helpers"; console.log(scale);',
  );
  generate(root, ["--include-tests"]);
  const report = (name) =>
    JSON.parse(
      readFileSync(join(root, "docs/Architecture", name + ".json"), "utf8"),
    );
  assert.deepEqual(report("test-coverage").testedFiles, [
    "libs/math/src/extra.ts",
  ]);
  assert.deepEqual(report("package-export-surfaces").surfaces["libs/math"], [
    "scale",
  ]);
});

test("generated JSON reports end with a final newline", (t) => {
  const lines = readFileSync(GENERATOR, "utf8").split("\n");
  const root = mkdtempSync(join(tmpdir(), "cdg-json-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const outputs = [
    ["dependency-graph.json", "json"],
    ["package-export-surfaces.json", "surfaces"],
    ["duplicate-symbols.json", "duplicateReport"],
    ["test-coverage.json", "testCoverageJson"],
    ["file-inventory.json", "inventory"],
    ["wasm-pairing.json", "wasmPairing"],
    ["parallel-pairing.json", "parallelPairing"],
    ["webgpu-pairing.json", "webgpuPairing"],
  ];
  const sample = { summary: { count: 1 }, runtime: [] };
  for (const [name, variable] of outputs) {
    const index = lines.findIndex(
      (line) => line.trim() === 'join(OUTPUT_DIR, "' + name + '"),',
    );
    assert.ok(index > 0, name);
    assert.equal(lines[index - 1].trim(), "writeFileSync(", name);
    let end = index + 1;
    while (end < lines.length && lines[end].trim() !== ");") end++;
    assert.ok(end < lines.length, name);
    const statement = lines.slice(index - 1, end + 1).join("\n");
    // Execute only this write statement, without scanning a whole project.
    new Function("writeFileSync", "join", "OUTPUT_DIR", variable, statement)(
      writeFileSync,
      join,
      root,
      sample,
    );
    const text = readFileSync(join(root, name), "utf8");
    const expected =
      variable === "surfaces"
        ? {
            generated: new Date().toISOString().split("T")[0],
            surfaces: sample,
          }
        : sample;
    assert.deepEqual(JSON.parse(text), expected, name);
    assert.equal(
      text,
      JSON.stringify(expected, null, 2) + "\n",
      name + " ends with exactly one newline",
    );
  }
});
