import { Lut } from "three/addons/math/Lut.js";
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

it.each(["rainbow", "cooltowarm", "blackbody", "grayscale"] as const)(
  "matches r187 scalar lookups across the %s palette",
  (palette) => {
    for (const intervals of [1, 7, 32]) {
      const native = new ScalarColorMap(palette, intervals).setRange(-3, 5);
      const ref = new Lut(palette, intervals).setMin(-3).setMax(5);
      for (let step = -2; step <= intervals * 2 + 2; step++) {
        const value = -3 + (4 * step) / intervals;
        const color = native.sample(value, [0, 0, 0]);
        ref
          .getColor(value)
          .toArray()
          .forEach((channel, i) => expect(color[i]).toBeCloseTo(channel, 12));
      }
    }
  },
);

it("reconfigures named stops, copies the sampled range and retains independent snapshots", () => {
  const stops: [number, number][] = [
    [0, 0x110033],
    [0.25, 0x336699],
    [1, 0xfedcba],
  ];
  ScalarColorMap.registerPalette("unit-custom", stops);
  const map = new ScalarColorMap()
    .setMin(-2)
    .setMax(5)
    .setPalette("unit-custom", 8);
  const ref = new Lut()
    .addColorMap("unit-custom", stops)
    .setColorMap("unit-custom", 8)
    .setMin(-2)
    .setMax(5);
  const copy = new ScalarColorMap().copy(map),
    refCopy = new Lut().copy(ref);
  for (const x of [-8, -2, -1.5, 0, 1, 3, 5, 9]) {
    const expected = refCopy.getColor(x).toArray();
    copy
      .sample(x, [0, 0, 0])
      .forEach((v, i) => expect(v).toBeCloseTo(expected[i], 12));
  }
  const previous = copy.legend();
  stops[0][1] = 0;
  ScalarColorMap.registerPalette("unit-custom", [
    [0, 0],
    [1, 0],
  ]);
  expect(map.legend()).toEqual(previous);
  expect(map.setPalette("unit-custom", 2)).toBe(map);
  expect(map.sample(0, [1, 1, 1])).toEqual([0, 0, 0]);
  expect(copy.intervals).toBe(8);
  expect(copy.legend()).toEqual(previous);
  expect(() => copy.setPalette([], 3)).toThrow();
  expect(copy.legend()).toEqual(previous);
  expect(() => copy.writeCanvasLegend(new Uint8ClampedArray(3))).toThrow();
  expect(copy.setPalette().legend()).toEqual(
    new ScalarColorMap("rainbow", 32).legend(),
  );
});

it("writes the descending canvas strip into caller-owned pixels", () => {
  const map = new ScalarColorMap(
    [
      [0, 0],
      [0.5, 0xff0000],
      [1, 0xffffff],
    ],
    4,
  );
  const pixels = new Uint8ClampedArray(16).fill(17);
  expect(map.writeCanvasLegend(pixels)).toBe(pixels);
  expect(Array.from(pixels)).toEqual([
    255, 128, 128, 255, 255, 0, 0, 255, 128, 0, 0, 255, 0, 0, 0, 255,
  ]);
  expect(map.writeCanvasLegend()).toEqual(pixels);
});
