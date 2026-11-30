import { composeUsd } from "../src/usd-compose.js";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { createUsdLoader } from "../src/usd.js";
const load = (name: string) =>
  createUsdLoader().load(
    new Response(
      new Uint8Array(
        readFileSync(new URL("./fixtures/usd/" + name, import.meta.url)),
      ),
    ),
    name,
  );
it("keeps variant-only objects out of the authored prim index and reproduces OpenUSD's two alternatives", async () => {
  const binary = await load("variants.usdc"),
    ascii = await load("variants.usda");
  expect(binary.roots).toEqual(ascii.roots);
  expect([...binary.prims.keys()]).toEqual(["/Model"]);
  const choices = binary.roots[0].variantSets!.get("shape")!;
  expect(choices.get("box")!.children[0].typeName).toBe("Cube");
  expect(choices.get("round")!.children[0].typeName).toBe("Sphere");
});

it("attaches nested sets and same-path properties to their authored branch", async () => {
  const a = await load("variants-nested.usdc"),
    text = await load("variants-nested.usda");
  expect(a.roots).toEqual(text.roots);
  expect([...a.prims.keys()]).toEqual(["/World", "/World/Always"]);
  const red = a.roots[0].variantSets!.get("model")!.get("red")!;
  expect(
    red.variantSets?.get("details")?.get("heavy")?.properties.get("count")
      ?.value,
  ).toBe(5);
  expect(red.properties.get("color")?.value).toEqual([1, 0, 0]);
  expect(red.children[0].path).toBe("/World/Panel");
  expect(a.prims.has(red.children[0].path)).toBe(false);
});

it("composes the same binary Cube and Sphere alternatives as OpenUSD", async () => {
  const layer = await load("variants.usdc");
  expect((await composeUsd(layer)).prims.get("/Model/Solid")?.typeName).toBe(
    "Cube",
  );
  const override = await composeUsd(layer, {
    variantSelections: new Map([["/Model", new Map([["shape", "round"]])]]),
  });
  expect(override.prims.get("/Model/Solid")?.typeName).toBe("Sphere");
  expect(
    override.prims.get("/Model/Solid")?.properties.get("radius")?.value,
  ).toBe(3);
});
