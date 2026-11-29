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
