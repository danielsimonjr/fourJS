import { Matrix4, Vector3, Vector4 } from "@fourjs/math";
import { wideLineGeometry } from "../src/wide-lines.js";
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

describe("screen-space wide lines", () => {
  const points = (...coords: number[][]) =>
    coords.map(([x, y, z]) => new Vector3(x, y, z));
  const opts = {
    clipFromLocal: new Matrix4(),
    viewportWidth: 120,
    viewportHeight: 80,
    width: 8,
  };
  it("maintains the authored width in pixels at different depths and clips near/far crossings", () => {
    for (const depthRange of ["negative-one-to-one", "zero-to-one"] as const) {
      const matrix = new Matrix4().setPerspective(
        Math.PI / 2,
        1.5,
        1,
        10,
        depthRange,
      );
      const g = wideLineGeometry(points([-1, 0, -2], [2, 1, -8]), {
        ...opts,
        clipFromLocal: matrix,
        depthRange,
      });
      function xy(i: number) {
        const p = g.positions,
          h = new Vector4(p[3 * i], p[3 * i + 1], p[3 * i + 2], 1).applyMatrix4(
            matrix,
          );
        return [(h.x / h.w) * 60, (h.y / h.w) * 40];
      }
      for (const [a, b] of [
        [0, 1],
        [2, 5],
      ]) {
        const [x, y] = xy(a),
          [u, v] = xy(b);
        expect(Math.hypot(x - u, y - v)).toBeCloseTo(8, 4);
      }
      const crossing = wideLineGeometry(points([-1, 0, 1], [2, 1, -12]), {
        ...opts,
        clipFromLocal: matrix,
        depthRange,
      });
      expect(crossing.vertexCount).toBe(6);
      expect(crossing.positions[2]).toBeCloseTo(-1);
      expect(crossing.positions[8]).toBeCloseTo(-10);
      crossing.dispose();
      g.dispose();
    }
  });
  it("joins polylines, bevels sharp turns and skips hidden and collapsed segments", () => {
    const v = points([-0.5, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0.5, 0]);
    const joined = wideLineGeometry(v, opts),
      bevel = wideLineGeometry(v, { ...opts, miterLimit: 1 }),
      closed = wideLineGeometry([...v, v[0]], { ...opts, closed: true });
    expect(joined.vertexCount).toBe(12);
    expect(bevel.vertexCount).toBe(15);
    expect(closed.vertexCount).toBe(18);
    const pairs = wideLineGeometry(
      points(
        [0, 0, 2],
        [0.5, 0, 3],
        [0, 0, 0],
        [0, 0, 0.5],
        [0, 0, 0],
        [1, 0, 0],
      ),
      { ...opts, segments: true },
    );
    expect(pairs.vertexCount).toBe(6);
    for (const g of [joined, bevel, closed, pairs]) g.dispose();
    expect(() => wideLineGeometry(v, { ...opts, width: 0 })).toThrow();
    expect(() =>
      wideLineGeometry(v, { ...opts, segments: true, closed: true }),
    ).toThrow();
    expect(() =>
      wideLineGeometry(v.slice(1), { ...opts, segments: true }),
    ).toThrow();
    expect(() =>
      wideLineGeometry(v, {
        ...opts,
        clipFromLocal: new Matrix4().makeScale(0, 1, 1),
      }),
    ).toThrow();
    expect(() => wideLineGeometry(points([NaN, 1, 1]), opts)).toThrow();
  });
});
