import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, sep } from "node:path";
import { expect, it } from "vitest";

const root = join(
  dirname(createRequire(import.meta.url).resolve("three")),
  "..",
);
const ledger = readFileSync(
  new URL("../../../docs/R187-NODE-MODULES.md", import.meta.url),
  "utf8",
);
it.each([
  ["src/nodes", 220],
  ["examples/jsm/tsl", 69],
  ["examples/jsm/pipelines", 2],
  ["examples/jsm/transpiler", 8],
])("maps every pinned %s source file exactly once", (directory, count) => {
  const section = ledger
    .split("## " + directory + " (" + count + ")")[1]
    ?.split("\n## ")[0];
  expect(section).toBeDefined();
  const expected = readdirSync(join(root, directory), { recursive: true })
    .filter((path) => path.endsWith(".js"))
    .map((path) => path.split(sep).join("/"))
    .sort((a, b) => a.localeCompare(b));
  expect(expected).toHaveLength(count);
  const names = Array.from(
    section.matchAll(/`([\w/]+\.js)`/g),
    (match) => match[1],
  );
  expect(names.sort((a, b) => a.localeCompare(b))).toEqual(expected);
});
