import { readFile } from "node:fs/promises";
import { createUsdLoader } from "@fourjs/assets";
import { resolveWorldTransform } from "@fourjs/scene";
import { expect, it } from "vitest";
import { instantiateUsd } from "../src/index.js";
const fixture = await readFile(
  new URL("./fixtures/usd/animated.usda", import.meta.url),
  "utf8",
);
const scene = async (text: string) =>
  instantiateUsd(
    await createUsdLoader().load(new Response(text), "animated.usda"),
  );
it("replays interpolated OpenUSD transforms, held visibility, and animated ancestor resets", async () => {
  const s = await scene(fixture);
  expect(s.timeline.startTime).toBe(0);
  expect(s.timeline.endTime).toBe(2);
  expect(s.timeline.timeCodesPerSecond).toBe(24);
  const node = s.nodes.get("/Mover")!,
    fixed = s.nodes.get("/Mover/Fixed")!;
  expect(node.transform.localMatrix.elements[12]).toBe(0);
  s.timeline.setTime(1);
  const m = resolveWorldTransform(node).elements;
  expect(m[0]).toBeCloseTo(0);
  expect(m[1]).toBeCloseTo(1);
  expect([...m].slice(12, 15)).toEqual([3, 1, 0]);
  const f = resolveWorldTransform(fixed).elements;
  expect(f[12]).toBeCloseTo(7);
  expect(f[13]).toBeCloseTo(0);
  expect(node.visible).toBe(true);
  s.timeline.setTime(1.5);
  expect(node.visible).toBe(false);
  s.timeline.setTime(10);
  expect(node.transform.localMatrix.elements[12]).toBe(5);
  s.timeline.setTime(-2);
  expect(node.transform.localMatrix.elements[12]).toBe(1);
  expect(node.visible).toBe(true);
  expect(() => s.timeline.setTime(NaN)).toThrow();
  s.dispose();
});
it.each([
  ["timeCodesPerSecond = 24", "timeCodesPerSecond = 0"],
  ["0: (1,0,0)", "bad: (1,0,0)"],
  ["0: (1,0,0), 48: (5,2,0)", ""],
  ['{0: "inherited", 36: "invisible"}', "3"],
])("rejects invalid authored timeline %s", async (a, b) => {
  await expect(scene(fixture.replace(a, b))).rejects.toThrow();
});
