import { describe, expect, it } from "vitest";
import { BufferGeometry, creasedNormalsGeometry } from "../src/index.js";

describe("creased shading normals", () => {
  it("smooths across an attribute seam only above the face-angle threshold", () => {
    const mesh = new BufferGeometry({
      positions: new Float32Array([
        0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0,
      ]),
      uvs: new Float32Array([0, 0, 1, 0, 0, 1, 1, 1, 0, 1, 1, 0]),
    });
    const smooth = creasedNormalsGeometry(mesh, Math.PI * 0.75),
      sharp = creasedNormalsGeometry(mesh);
    expect(smooth.normals![1]).toBeCloseTo(Math.SQRT1_2);
    expect(smooth.normals![2]).toBeCloseTo(Math.SQRT1_2);
    expect([...sharp.normals!.slice(0, 3)]).toEqual([0, 0, 1]);
    expect(smooth.uvs).toEqual(mesh.uvs);
    expect(mesh.normals).toBeUndefined();
    mesh.dispose();
    smooth.dispose();
    sharp.dispose();
  });
  it.each([
    [0, 1],
    [-(2 ** 31), 1],
    [2 ** 33, 1],
    [-(2 ** 33), 1],
    [1, Number.MIN_VALUE],
  ])(
    "smooths shared corners at origin %s with position cells of size %s",
    (origin, cell) => {
      // At large world coordinates a single Float32 step spans many cells.
      const near = origin;
      const far = origin + Math.max(1, Math.abs(origin) / 65536);
      const mesh = new BufferGeometry({
        positions: Float32Array.of(
          near,
          near,
          near,
          far,
          near,
          near,
          near,
          far,
          near,
          near,
          near,
          near,
          near,
          near,
          far,
          far,
          near,
          near,
        ),
      });
      const result = creasedNormalsGeometry(mesh, Math.PI, cell);
      const normals = result.normals!;
      for (const vertex of [0, 1, 3, 5]) {
        expect(normals[vertex * 3 + 1]).toBeCloseTo(Math.SQRT1_2);
        expect(normals[vertex * 3 + 2]).toBeCloseTo(Math.SQRT1_2);
      }
      expect(Array.from(normals.slice(6, 9))).toEqual([0, 0, 1]);
      expect(Array.from(normals.slice(12, 15))).toEqual([0, 1, 0]);
      result.dispose();
      mesh.dispose();
    },
  );

  it("groups signed zeros and leaves cancelled opposite normals finite", () => {
    const mesh = new BufferGeometry({
      positions: Float32Array.of(
        0,
        0,
        0,
        1,
        0,
        0,
        0,
        1,
        0,
        -0,
        -0,
        -0,
        -0,
        1,
        -0,
        1,
        -0,
        -0,
      ),
    });
    const result = creasedNormalsGeometry(mesh, Math.PI);
    expect(result.normals).toEqual(new Float32Array(18));
    for (const size of [-1, Infinity, Number.NaN]) {
      expect(() => creasedNormalsGeometry(mesh, Math.PI, size)).toThrow(
        /cell size/,
      );
    }
    result.dispose();
    mesh.dispose();
  });

  it("expands indexed triangles and preserves zero normals on degenerate faces", () => {
    const mesh = new BufferGeometry({
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      indices: new Uint16Array([0, 1, 2, 0, 0, 0]),
    });
    for (const angle of [0, Math.PI]) {
      const result = creasedNormalsGeometry(mesh, angle);
      expect(result.indices).toBeUndefined();
      expect([...result.normals!.slice(9)]).toEqual(Array(9).fill(0));
      result.dispose();
    }
    expect(() => creasedNormalsGeometry(mesh, 4)).toThrow(RangeError);
    mesh.dispose();
  });
});
