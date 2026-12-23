import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

const ledger = readFileSync(
  new URL("../../../docs/R187-LIGHTING-EVIDENCE.md", import.meta.url),
  "utf8",
);

it.each([
  ["src/lights", 14],
  ["examples/jsm/csm", 5],
  ["examples/jsm/helpers", 14],
  ["examples/jsm/lighting", 11],
  ["examples/jsm/lights", 7],
])("accounts for each pinned %s module exactly once", (directory, count) => {
  // Module files in three 0.187.0.
  const actual = reference(directory);
  const section = ledger.split("### " + directory + "\n")[1]?.split("\n## ")[0];
  expect(actual).toHaveLength(count);
  expect(section).toBeDefined();
  const listed = Array.from(
    section.matchAll(/`([\w/]+\.js)`/g),
    (match) => match[1],
  );
  const byName = (a, b) => a.localeCompare(b);
  expect(listed.sort(byName)).toEqual(actual.sort(byName));
});
