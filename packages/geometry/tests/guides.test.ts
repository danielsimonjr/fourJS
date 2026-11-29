import { describe, expect, it } from "vitest";
import { axesGeometry, gridGeometry, polarGridGeometry } from "../src/index.js";

describe("native line guides", () => {
  it("gives each positive axis its own opaque color", () => {
    const axes = axesGeometry();
    expect(axes.mode).toBe("lines");
    expect([...axes.positions]).toEqual([
      0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1,
    ]);
    expect([...axes.colors!]).toEqual([
      1, 0, 0, 1, 1, 0, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 1,
    ]);
  });

  it("spans the Cartesian grid and distinguishes both central lines", () => {
    const grid = gridGeometry({
      size: 4,
      divisions: 2,
      color: [1, 0, 0],
      centerColor: [0, 1, 0],
    });
    expect(grid.vertexCount).toBe(12);
    expect([...grid.positions.slice(12, 24)]).toEqual([
      -2, 0, 0, 2, 0, 0, 0, 0, -2, 0, 0, 2,
    ]);
    expect([...grid.colors!.slice(16, 24)]).toEqual([0, 1, 0, 1, 0, 1, 0, 1]);
    expect(gridGeometry().vertexCount).toBe(44);
  });

  it("closes every polar ring, supports a spoke-free grid and scales the radii", () => {
    const grid = polarGridGeometry({
      radius: 3,
      rings: 2,
      segments: 4,
      spokes: 0,
    });
    expect(grid.vertexCount).toBe(16);
    expect([...grid.positions.slice(0, 3)]).toEqual([1.5, 0, 0]);
    expect([...grid.positions.slice(21, 24)]).toEqual([1.5, 0, 0]);
    expect([...grid.positions.slice(-3)]).toEqual([3, 0, 0]);
    const full = polarGridGeometry({
      color: [1, 0, 0],
      alternateColor: [0, 1, 0],
    });
    expect(full.vertexCount).toBe(2 * (16 + 8 * 64));
    expect([...full.colors!.slice(8, 12)]).toEqual([0, 1, 0, 1]);
  });

  it("rejects invalid extents and subdivisions", () => {
    expect(() => axesGeometry(0)).toThrow(RangeError);
    expect(() => gridGeometry({ divisions: 1.5 })).toThrow(RangeError);
    expect(() => polarGridGeometry({ segments: 2 })).toThrow(RangeError);
  });
});
