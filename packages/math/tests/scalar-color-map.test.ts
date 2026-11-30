import { expect, it } from "vitest";
import { ScalarColorMap } from "../src/index.js";
it("maps, quantizes and clamps a scalar range and exports a matching legend", () => {
  const map = new ScalarColorMap(
    [
      [0, 0],
      [0.25, 0xff0000],
      [1, 0xffffff],
    ],
    4,
  ).setRange(-2, 2);
  expect(map.sample(-4, [0, 0, 0])).toEqual([0, 0, 0]);
  expect(map.sample(-0.7, [0, 0, 0])).toEqual([1, 0, 0]);
  expect(map.sample(0, [0, 0, 0])).toEqual([1, 1 / 3, 1 / 3]);
  expect([...map.legend().slice(0, 4)]).toEqual([255, 255, 255, 255]);
  expect([...map.legend().slice(-4)]).toEqual([0, 0, 0, 255]);
});
it("handles finite domains whose span overflows and rejects malformed maps", () => {
  const map = new ScalarColorMap().setRange(
    -Number.MAX_VALUE,
    Number.MAX_VALUE,
  );
  expect(map.sample(0, [0, 0, 0])).toEqual([0, 1, 0]);
  expect(map.sample(Infinity, [0, 0, 0])).toEqual([1, 0, 0]);
  expect(() => map.sample(NaN, [0, 0, 0])).toThrow();
  expect(() => map.setRange(2, 1)).toThrow();
  expect(() => new ScalarColorMap("grayscale", 0)).toThrow();
  for (const stops of [
    [],
    [
      [0, 0],
      [0, 1],
      [1, 1],
    ],
    [
      [0, 0],
      [1, -1],
    ],
  ] as const)
    expect(() => new ScalarColorMap(stops)).toThrow();
});
