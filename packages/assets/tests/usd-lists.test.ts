import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { createUsdLoader, composeUsd } from "../src/index.js";
import { applyUsdListEdit } from "../src/usd-list.js";
const fixture = (s: string) =>
  readFile(new URL("./fixtures/usd/lists/" + s, import.meta.url));
const load = (text: string | Uint8Array) =>
  createUsdLoader().load(
    new Response(
      typeof text === "string" ? text : Uint8Array.from(text).buffer,
    ),
    "stage.usda",
  );
it("matches all five composed OpenUSD relationship operator buckets", async () => {
  const raw = await load(await fixture("stage.usda")),
    op = raw.roots[0].properties.get("members")!.listOp!;
  expect(op.deleted).toEqual(["/E"]);
  expect(op.ordered).toEqual(["/G", "/B"]);
  const scene = await composeUsd(raw, { readExternalLayer: fixture });
  expect(scene.roots[0].properties.get("members")!.value).toEqual([
    "/G",
    "/B",
    "/F",
    "/C",
    "/D",
    "/E",
    "/A",
  ]);
});
it("deletes weaker inherited prims and preserves the strength order of prepended arcs", async () => {
  const weak =
    '#usda 1.0\nclass "C" { int n=1 } class "D" { int n=2 } def "P" (inherits=[</C>,</D>]) {}';
  const strong =
    '#usda 1.0\n(subLayers=[@base.usda@]) over "P" (delete inherits=</C>) {}';
  const s = await composeUsd(await load(strong), {
    readExternalLayer: () => Promise.resolve(new TextEncoder().encode(weak)),
  });
  expect(s.prims.get("/P")?.properties.get("n")?.value).toBe(2);
});
it("reorders only named item groups and honors an explicit empty list", () => {
  expect(
    applyUsdListEdit(["A", "B", "C", "D", "E"], {
      ordered: ["D", "B", "unknown"],
    }),
  ).toEqual(["A", "D", "E", "B", "C"]);
  expect(applyUsdListEdit(["A"], { explicit: [] })).toEqual([]);
});

it("compares reference dictionaries structurally and keeps scalar text distinct", () => {
  const a = new Map([
      ["assetPath", "model.usda"],
      ["primPath", "/P"],
    ]),
    b = new Map([...a].reverse());
  expect(applyUsdListEdit([a, "42", 42], { deleted: [b, 42] })).toEqual(["42"]);
});
