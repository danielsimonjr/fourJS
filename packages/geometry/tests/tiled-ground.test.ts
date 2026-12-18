import { expect, it } from "vitest";
import { tiledGroundGeometry } from "../src/index.js";

it("matches the default Babylon 9.40.0 tiled ground with native +Y winding", () => {
  const g = tiledGroundGeometry();
  expect(g.positions).toEqual(
    new Float32Array([-1, 0, -1, 1, 0, -1, -1, 0, 1, 1, 0, 1]),
  );
  expect(g.uvs).toEqual(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]));
  expect(g.normals).toEqual(
    new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
  );
  // Reference indices [1,3,2,0,1,2] use the opposite winding and triangle order.
  expect(g.indices).toEqual(new Uint16Array([0, 2, 1, 1, 2, 3]));
  g.dispose();
});

it("orders independent tile ranges along X first and restarts UVs at every seam", () => {
  const g = tiledGroundGeometry({
    xmin: -2,
    xmax: 4,
    zmin: 1,
    zmax: 5,
    subdivisions: Object.freeze({ w: 3, h: 2 }),
    precision: Object.freeze({ w: 2, h: 1 }),
  });
  expect(g.positions.length).toBe(6 * 6 * 3);
  expect(g.indices!.length).toBe(6 * 12);
  for (let tile = 0; tile < 6; tile++) {
    const x = -2 + 2 * (tile % 3),
      z = 1 + 2 * Math.floor(tile / 3);
    expect(Array.from(g.positions.slice(18 * tile, 18 * (tile + 1)))).toEqual([
      x,
      0,
      z,
      x + 1,
      0,
      z,
      x + 2,
      0,
      z,
      x,
      0,
      z + 2,
      x + 1,
      0,
      z + 2,
      x + 2,
      0,
      z + 2,
    ]);
    expect(Array.from(g.uvs!.slice(12 * tile, 12 * (tile + 1)))).toEqual([
      0, 0, 0.5, 0, 1, 0, 0, 1, 0.5, 1, 1, 1,
    ]);
    expect(
      Array.from(
        g.indices!.slice(12 * tile, 12 * (tile + 1)),
        (n) => n - 6 * tile,
      ),
    ).toEqual([0, 3, 1, 1, 3, 4, 1, 4, 2, 2, 4, 5]);
  }
  g.dispose();
});

it("promotes indices when duplicate seams exceed the 16-bit range", () => {
  const g = tiledGroundGeometry({
    subdivisions: { w: 2, h: 2 },
    precision: { w: 127, h: 128 },
  });
  expect(g.indices).toBeInstanceOf(Uint32Array);
  expect(g.indices!.at(-1)).toBe(4 * 128 * 129 - 1);
  g.dispose();
});

it.each([
  { xmin: 1 },
  { zmax: Infinity },
  { zmax: Number.MAX_VALUE },
  { precision: { w: 1200, h: 1200 } },
  { zmax: -2 },
  { xmin: Number.NaN },
  { xmax: Number.MAX_VALUE },
  { xmin: 1, xmax: 1 + Number.EPSILON },
  { subdivisions: { w: 0, h: 1 } },
  { precision: { w: 1, h: 1.5 } },
  { precision: { w: 65536, h: 65536 } },
  { subdivisions: { w: 20000, h: 20000 } },
])("rejects unusable ground options %j", (options) => {
  expect(() => tiledGroundGeometry(options)).toThrow(RangeError);
});
