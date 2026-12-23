import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);
const ledger = readFileSync(
  new URL("../../../docs/R187-NODE-MODULES.md", import.meta.url),
  "utf8",
);
it.each([
  ["src/nodes", 220],
  ["examples/jsm/tsl", 69],
  ["examples/jsm/pipelines", 2],
  ["examples/jsm/transpiler", 8],
])("maps every r187 %s source file exactly once", (directory, count) => {
  const section = ledger
    .split("## " + directory + " (" + count + ")")[1]
    ?.split("\n## ")[0];
  expect(section).toBeDefined();
  // Every .js path in that folder of the three 0.187.0 package
  const expected = reference(directory);
  expect(expected).toHaveLength(count);
  const names = Array.from(
    section.matchAll(/`([\w/]+\.js)`/g),
    (match) => match[1],
  );
  expect(names.sort((a, b) => a.localeCompare(b))).toEqual(expected);
});
