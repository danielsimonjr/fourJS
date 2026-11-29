import { describe, expect, it } from "vitest";
import { dashedLineGeometry } from "../src/index.js";
const p = (x: number, y = 0) => ({ x, y, z: 0 });
const style = { dashSize: 2, gapSize: 1 };
describe("dashed line geometry", () => {
  it("carries distance across corners and repeated points", () => {
    const g = dashedLineGeometry([p(0), p(1), p(1), p(1, 4)], style);
    expect(g.mode).toBe("lines");
    expect([...g.positions]).toEqual([
      0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 1, 0, 1, 2, 0, 1, 4, 0,
    ]);
  });
  it("applies signed phase and scale and resets disjoint pairs", () => {
    const g = dashedLineGeometry([p(0), p(2), p(4), p(6)], {
      ...style,
      scale: 2,
      offset: -1,
      segments: true,
    });
    expect([...g.positions]).toEqual([
      0.5, 0, 0, 1.5, 0, 0, 4.5, 0, 0, 5.5, 0, 0,
    ]);
  });
  it("closes solid loops and accepts empty paths", () => {
    expect(
      dashedLineGeometry([p(0), p(2), p(1, 1)], {
        ...style,
        gapSize: 0,
        closed: true,
      }).vertexCount,
    ).toBe(6);
    expect(dashedLineGeometry([], style).vertexCount).toBe(0);
  });
  it("rejects invalid patterns, positions and topology", () => {
    for (const invalid of [
      { scale: 0 },
      { gapSize: -1 },
      { dashSize: 0 },
      { offset: Infinity },
      { segments: true },
    ])
      expect(() =>
        dashedLineGeometry([p(0)], { ...style, ...invalid }),
      ).toThrow(RangeError);
    expect(() => dashedLineGeometry([p(NaN)], style)).toThrow(RangeError);
  });
});
