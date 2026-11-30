import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import * as THREE from "three";
import * as NativeMath from "@fourjs/math";
import { FrustumArray } from "@fourjs/render";
const referenceClasses = new Map(Object.entries(THREE));
const nativeClasses = new Map(Object.entries({ ...NativeMath, FrustumArray }));

it("accounts for every public r187 callable in each inventoried family", () => {
  const doc = readFileSync(
    new URL("../../../docs/guides/three-math-functions.md", import.meta.url),
    "utf8",
  );
  const sections = doc.split(/^### /m).slice(1);
  expect(sections.length).toBe(20);
  for (const section of sections) {
    const type = section.slice(0, section.indexOf("\n")),
      C = referenceClasses.get(type);
    const publicMethods = (object, prefix = "") =>
      Reflect.ownKeys(object)
        .filter(
          (key) =>
            key !== "constructor" &&
            !String(key).startsWith("_") &&
            typeof Object.getOwnPropertyDescriptor(object, key)?.value ===
              "function",
        )
        .map(
          (key) =>
            prefix +
            (key === Symbol.iterator ? "[Symbol.iterator]" : String(key)),
        );
    const expected = [
      ...publicMethods(C.prototype),
      ...publicMethods(C, "static "),
    ];
    for (const name of expected)
      expect(section, type + "." + name).toContain("`" + name + "`");
    const summary = doc
      .split("\n")
      .find((line) => line.startsWith("| " + type + " "));
    const counterpart = nativeClasses.get(type);
    const nativeNames = new Set([
      ...publicMethods(counterpart.prototype),
      ...publicMethods(counterpart, "static "),
    ]);
    const direct = expected.filter((name) => nativeNames.has(name));
    const directTable = section
      .split("Same-name native callables")[1]
      .split("\n\n")[0];
    for (const name of direct) {
      const row = directTable
        .split("\n")
        .find((line) => line.includes("`" + name + "`"));
      expect(row, type + "." + name).toMatch(/\.test\.(ts|mjs)\)/);
    }
    const counts = summary.split("|").slice(2, 5).map(Number);
    expect(counts[0]).toBe(expected.length);
    expect(counts[1]).toBe(direct.length);
    expect(counts[1] + counts[2]).toBe(counts[0]);
  }
});
