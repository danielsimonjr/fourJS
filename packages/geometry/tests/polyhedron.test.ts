import { describe, expect, it } from "vitest";
import {
  tetrahedronGeometry,
  octahedronGeometry,
  icosahedronGeometry,
  dodecahedronGeometry,
  polyhedronGeometry,
} from "../src/index.js";

describe("regular polyhedra", () => {
  it.each([
    [tetrahedronGeometry, 4],
    [octahedronGeometry, 8],
    [icosahedronGeometry, 20],
    [dodecahedronGeometry, 36],
  ] as const)(
    "subdivides every input triangle and projects it onto the requested sphere",
    (build, triangles) => {
      for (const detail of [0, 1, 2]) {
        const geometry = build({ radius: 2, detail });
        expect(geometry.vertexCount).toBe(triangles * 3 * (detail + 1) ** 2);
        expect(geometry.indices).toBeUndefined();
        for (let i = 0; i < geometry.positions.length; i += 3) {
          const [x, y, z] = geometry.positions.subarray(i, i + 3);
          expect(Math.hypot(x, y, z)).toBeCloseTo(2);
          const [nx, ny, nz] = geometry.normals!.subarray(i, i + 3);
          expect(Math.hypot(nx, ny, nz)).toBeCloseTo(1);
          expect(x * nx + y * ny + z * nz).toBeGreaterThan(0);
          if (detail > 0) {
            expect(nx).toBeCloseTo(x / 2);
            expect(ny).toBeCloseTo(y / 2);
            expect(nz).toBeCloseTo(z / 2);
          }
        }
      }
    },
  );

  // Position, normal and UV samples from three@0.187.0, including its pole
  // longitude and the wrap beyond u=1 on a subdivided face crossing the seam.
  it.each([
    [
      tetrahedronGeometry,
      0,
      0,
      [-0.57735026, -0.57735026, 0.57735026],
      [-0.57735026, 0.57735026, 0.57735026],
      [0.625, 0.30408671],
    ],
    [
      octahedronGeometry,
      0,
      0,
      [0, 1, 0],
      [0.57735026, 0.57735026, 0.57735026],
      [0.875, 1],
    ],
    [
      icosahedronGeometry,
      2,
      378,
      [0.73002559, -0.6529547, -0.20177411],
      [0.73002559, -0.6529547, -0.20177411],
      [1.04291785, 0.27352917],
    ],
    [
      dodecahedronGeometry,
      1,
      0,
      [-0.309017, 0.5, 0.809017],
      [-0.309017, 0.5, 0.809017],
      [0.69193012, 0.66666669],
    ],
  ] as const)(
    "matches the r187 reference vertex",
    (build, detail, vertex, position, normal, uv) => {
      const geometry = build({ detail });
      for (let i = 0; i < 3; i++) {
        expect(geometry.positions[3 * vertex + i]).toBeCloseTo(position[i], 6);
        expect(geometry.normals![3 * vertex + i]).toBeCloseTo(normal[i], 6);
      }
      for (let i = 0; i < 2; i++)
        expect(geometry.uvs![2 * vertex + i]).toBeCloseTo(uv[i], 6);
    },
  );

  it("validates custom triangle data and subdivision arguments", () => {
    const vertices = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    const indices = new Uint16Array([0, 1, 2]);
    expect(polyhedronGeometry({ vertices, indices }).vertexCount).toBe(3);
    expect(() =>
      polyhedronGeometry({ vertices: [NaN, 0, 0], indices }),
    ).toThrow(RangeError);
    expect(() => polyhedronGeometry({ vertices: [0], indices })).toThrow(
      RangeError,
    );
    for (const bad of [[0], [0, 1, 3], [0, 1, -1], [0, 1, 1.5]]) {
      expect(() => polyhedronGeometry({ vertices, indices: bad })).toThrow(
        RangeError,
      );
    }
    expect(() => tetrahedronGeometry({ detail: -1 })).toThrow(RangeError);
    expect(() => tetrahedronGeometry({ radius: 0 })).toThrow(RangeError);
    expect(icosahedronGeometry().drawCount).toBe(60);
    expect(octahedronGeometry().drawCount).toBe(24);
    expect(dodecahedronGeometry().drawCount).toBe(108);
  });
});
