import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  accessSync,
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parseYaml } from "../yaml.mjs";

test("the standalone Node bin finds packages through pnpm-workspace.yaml", (t) => {
  const root = mkdtempSync(join(tmpdir(), "standalone-pnpm-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "libs", "sample", "src"), { recursive: true });
  for (const [file, text] of [
    ["package.json", '{"name":"pnpm-example","private":true}'],
    ["pnpm-workspace.yaml", "packages:\n  - 'libs/*' # libraries\n"],
    [
      "libs/sample/package.json",
      '{"name":"@sample/pnpm","exports":{".":"./src/index.ts"}}',
    ],
    ["libs/sample/src/index.ts", "export const one = 1;\n"],
  ])
    writeFileSync(join(root, file), text);
  const bin = fileURLToPath(
    new URL("dist/create-dependency-graph.js", import.meta.url),
  );
  execFileSync(process.execPath, [bin, "--root=" + root], { cwd: root });
  const graph = JSON.parse(
    readFileSync(join(root, "docs/Architecture/dependency-graph.json"), "utf8"),
  );
  assert.ok(graph.modules["libs/sample"]["libs/sample/src/index.ts"]);
});

test("the standalone Node bin includes its scanner and writes a graph outside the workspace", (t) => {
  const root = mkdtempSync(join(tmpdir(), "standalone-graph-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cli = join(root, "graph.cjs");
  const builtBin = new URL("dist/create-dependency-graph.js", import.meta.url);
  if (process.platform !== "win32") accessSync(builtBin, constants.X_OK);
  copyFileSync(builtBin, cli);
  assert.equal(
    readFileSync(cli, "utf8").split("\n", 1)[0],
    "#!/usr/bin/env node",
  );
  const packageDir = join(root, "packages", "sample"),
    source = join(packageDir, "src");
  mkdirSync(source, { recursive: true });
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({
      name: "graph-example",
      private: true,
      workspaces: ["packages/*"],
    }),
  );
  writeFileSync(
    join(packageDir, "package.json"),
    JSON.stringify({
      name: "@sample/math",
      exports: {
        ".": "./src/index.ts",
        "./addons/square.js": { import: "./dist/addons/square.js" },
        "./arithmetic/cube": { import: "./dist/cube.js" },
        "./arithmetic/fourth": "./dist/fourth.js",
      },
    }),
  );
  writeFileSync(
    join(source, "index.ts"),
    'import { double } from "./util.js";\nexport function calculate(n:number) {return double(n)+1;}\n',
  );
  writeFileSync(
    join(source, "util.ts"),
    "export function double(n:number) {return n*2;}\nexport function uncalled() {return 42;} // uncalled() is an example in a comment\n",
  );
  mkdirSync(join(source, "addons"));
  writeFileSync(
    join(source, "addons", "square.ts"),
    "export function square(n:number) {return n*n;}\n",
  );
  // The public subpath can differ from the emitted filename. Both routes
  // must be roots even without static imports from a test or another file.
  writeFileSync(
    join(source, "cube.ts"),
    "export const cube = (n:number) => n ** 3;\n",
  );
  writeFileSync(
    join(source, "fourth.ts"),
    "export const fourth = (n:number) => n ** 4;\n",
  );
  const docs = join(root, "docs", "Architecture");
  execFileSync(process.execPath, ["-e", "require('./graph.cjs')"], {
    cwd: root,
  });
  assert.equal(existsSync(docs), false);
  execFileSync(process.execPath, [cli, "--root=" + root], { cwd: root });
  const graph = JSON.parse(
    readFileSync(join(docs, "dependency-graph.json"), "utf8"),
  );
  assert.deepEqual(
    graph.modules["packages/sample"]["packages/sample/src/index.ts"]
      .internalDependencies,
    [{ file: "./util.js", imports: ["double"] }],
  );
  assert.ok(
    graph.modules["packages/sample/addons"][
      "packages/sample/src/addons/square.ts"
    ],
  );
  assert.ok(graph.modules["packages/sample"]["packages/sample/src/cube.ts"]);
  assert.ok(graph.modules["packages/sample"]["packages/sample/src/fourth.ts"]);
  const report = readFileSync(join(docs, "unused-analysis.md"), "utf8");
  const candidates = report
    .split("## Unreferenced Anywhere")[1]
    .split("\n## ")[0];
  assert.match(candidates, /`uncalled` \(function\)/);
  const asYaml = parseYaml(
    readFileSync(join(docs, "dependency-graph.yaml"), "utf8"),
  );
  assert.deepEqual(asYaml.modules, graph.modules);
});
