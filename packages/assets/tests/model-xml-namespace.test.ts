import { expect, it } from "vitest";
import { createUsdLoader } from "../src/index.js";
import { visitModelXml, type ModelXmlTag } from "../src/model-package.js";

const reject = (message: string): never => {
  throw new Error(message);
};

it("refuses element prefixes that only name a property of every object", () => {
  for (const prefix of [
    "constructor",
    "toString",
    "hasOwnProperty",
    "__proto__",
  ])
    expect(() =>
      visitModelXml(`<${prefix}:model/>`, reject, () => undefined),
    ).toThrow("Undeclared model XML namespace.");
});

it("resolves declared prefixes whatever their spelling", () => {
  const seen: ModelXmlTag[] = [];
  visitModelXml(
    '<a xmlns="urn:a" xmlns:constructor="urn:c" xmlns:__proto__="urn:p"><constructor:b/><__proto__:c/><d/></a>',
    reject,
    (tag) => seen.push(tag),
  );
  expect(seen.map((tag) => tag.ns)).toEqual([
    "urn:a",
    "urn:c",
    "urn:p",
    "urn:a",
  ]);
  expect(Object.getPrototypeOf(seen[0].namespaces)).toBeNull();
});

it("keeps USDA metadata named after an object property as authored", async () => {
  const scene = await createUsdLoader().load(
    new Response(
      '#usda 1.0\ndef "X" (\n constructor = 5\n toString = "t"\n) {\n}\n',
    ),
    "meta.usda",
  );
  expect(scene.roots[0].metadata.get("constructor")).toBe(5);
  expect(scene.roots[0].metadata.get("toString")).toBe("t");
});
