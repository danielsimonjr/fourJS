import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const generator = fileURLToPath(
  new URL("create-dependency-graph.ts", import.meta.url),
);

test("the file inventory leaves out files that git ignores", (t) => {
  const root = mkdtempSync(join(tmpdir(), "graph-ignored-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [file, text] of [
    [
      "package.json",
      '{"name":"fx","private":true,"workspaces":["packages/*"]}',
    ],
    [
      "packages/a/package.json",
      '{"name":"@fx/a","exports":{".":"./src/index.ts"}}',
    ],
    ["packages/a/src/index.ts", "export const one = 1;\n"],
    ["docs/guide.ts", "export const guide = 1;\n"],
    ["docs/api/media/built.ts", "export const built = 1;\n"],
    [".gitignore", "docs/api\n"],
  ]) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  const inventory = () => {
    execFileSync("bun", [generator, `--root=${root}`], { cwd: root });
    const path = join(root, "docs/Architecture/file-inventory.json");
    return JSON.parse(readFileSync(path, "utf8")).files.map(({ file }) => file);
  };
  // Without a repository there is no ignore list.
  assert.ok(inventory().includes("docs/api/media/built.ts"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  assert.deepEqual(inventory().sort(), [
    "docs/guide.ts",
    "packages/a/src/index.ts",
  ]);
});
