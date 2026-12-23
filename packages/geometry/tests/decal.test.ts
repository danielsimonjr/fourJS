import { Matrix4, Quaternion, Triangle, Vector3 } from "@fourjs/math";
import { describe, expect, it } from "vitest";
import { BufferGeometry, decalGeometry } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

interface Surface {
  p: ArrayLike<number>;
  uv: ArrayLike<number>;
  n: ArrayLike<number>;
}
function triangles(surface: Surface) {
  const result = [];
  for (let i = 0; i < surface.p.length / 3; i += 3) {
    const read = (array: ArrayLike<number>, k: number) =>
      new Vector3().fromArray(array, 3 * (i + k));
    result.push({
      triangle: new Triangle(
        read(surface.p, 0),
        read(surface.p, 1),
        read(surface.p, 2),
      ),
      i,
    });
  }
  return result;
}

// A clipped polygon can have different internal diagonals. Check samples
// inside each triangle against the other's surface and interpolated attributes.
function verifySurface(a: Surface, b: Surface) {
  const first = triangles(a),
    second = triangles(b);
  expect(first.reduce((sum, f) => sum + f.triangle.getArea(), 0)).toBeCloseTo(
    second.reduce((sum, f) => sum + f.triangle.getArea(), 0),
    5,
  );
  for (const { triangle, i } of first) {
    if (triangle.getArea() < 1e-9) continue;
    for (const weights of [
      [0.72, 0.16, 0.12],
      [0.16, 0.72, 0.12],
      [0.12, 0.16, 0.72],
    ]) {
      const sample = triangle.a
        .clone()
        .multiplyScalar(weights[0])
        .addScaledVector(triangle.b, weights[1])
        .addScaledVector(triangle.c, weights[2]);
      let matched = false;
      for (const { triangle: other, i: j } of second) {
        if (other.getArea() < 1e-9) continue;
        if (
          other.closestPointToPoint(sample, new Vector3()).distanceTo(sample) >
          2e-6
        )
          continue;
        const uvw = other.getBarycoord(sample, new Vector3());
        if (!uvw || Math.min(uvw.x, uvw.y, uvw.z) < -2e-4) continue;
        expect(
          other.getNormal(new Vector3()).dot(triangle.getNormal(new Vector3())),
        ).toBeGreaterThan(0.999);
        for (const [from, to, size] of [
          [a.uv, b.uv, 2],
          [a.n, b.n, 3],
        ] as const) {
          for (let component = 0; component < size; component++) {
            const avg = (
              values: ArrayLike<number>,
              offset: number,
              w: readonly number[],
            ) =>
              w.reduce(
                (s, k, c) => s + k * values[(offset + c) * size + component],
                0,
              );
            expect(avg(from, i, weights)).toBeCloseTo(
              avg(to, j, uvw.toArray()),
              4,
            );
          }
        }
        matched = true;
        break;
      }
      expect(matched).toBe(true);
    }
  }
}

describe("decal projection", () => {
  it.each([true, false])(
    "matches r187 world surfaces, interpolated normals and UVs on a transformed hierarchy (indexed %s)",
    (indexed) => {
      const positions = new Float32Array([
        -2, -1, -0.9, 2, -1, 0.3, 1.8, 1.7, 0.5, -2, 1.3, 0.1,
      ]);
      const normals = new Float32Array([
        0, 0.2, 1, 0.3, 0, 1, 0.2, 0.4, 0.9, -0.3, 0, 1,
      ]);
      const indices = new Uint16Array([0, 1, 2, 0, 2, 3]);
      let source = new BufferGeometry({ positions, normals, indices });
      if (!indexed) source = source.toNonIndexed();
      // Quaternions of the r187 Euler angles (0.3, -0.5, 0.2) for the group,
      // (-0.4, 0.25, -0.1) for the mesh and (0.13, -0.34, 0.28) for the decal.
      const placement = reference<{
        group: [number, number, number, number];
        mesh: [number, number, number, number];
        orientation: [number, number, number, number];
        center: [number, number, number];
      }>("placement");
      const group = new Matrix4().compose(
        new Vector3(2, -1, 4),
        new Quaternion(...placement.group),
        new Vector3(1.4, 0.8, 1.1),
      );
      const mesh = new Matrix4().compose(
        new Vector3(0.1, 0.4, -0.2),
        new Quaternion(...placement.mesh),
        new Vector3(-0.8, 1.2, 1.7),
      );
      const out = decalGeometry(source, {
        worldMatrix: group.multiply(mesh),
        position: new Vector3(...placement.center),
        size: new Vector3(-2.3, 1.65, 0.9),
        orientation: new Quaternion(...placement.orientation),
      });
      expect(out.vertexCount).toBeGreaterThan(3);
      const actual = { p: out.positions, uv: out.uvs!, n: out.normals! };
      const expected = reference<Surface>(`indexed ${indexed}`);
      verifySurface(actual, expected);
      verifySurface(expected, actual);
      expect(
        [...out.uvs!].every((value) => value >= -1e-6 && value <= 1 + 1e-6),
      ).toBe(true);
    },
  );

  it("clips all six faces, supports absent normals and omits zero-area contacts", () => {
    const shape = (vertices: number[]) =>
      new BufferGeometry({ positions: new Float32Array(vertices) });
    for (let axis = 0; axis < 3; axis++)
      for (const sign of [-1, 1]) {
        const outside = [0, 0, 0, 0.2, 0.3, 0, 0.1, 0.2, 0.1];
        for (const i of [0, 3, 6]) outside[i + axis] += 2 * sign;
        const out = decalGeometry(shape(outside));
        expect(out.vertexCount).toBe(0);
        expect(out.normals).toBeUndefined();
      }
    const src = shape([-0.5, -0.5, 0, 0.5, -0.5, 0, 0, 0.5, 0]),
      out = decalGeometry(src, { size: { x: 1, y: 1, z: 0 } });
    expect(out.positions).toEqual(src.positions);
    expect([...out.uvs!]).toEqual([0, 0, 1, 0, 0.5, 1]);
    expect(out.normals).toBeUndefined();
    expect(decalGeometry(shape([0, 0, 0, 0, 0, 0, 1, 0, 0])).vertexCount).toBe(
      0,
    );
    expect(decalGeometry(shape([])).vertexCount).toBe(0);
    expect(() =>
      decalGeometry(
        new BufferGeometry({ positions: new Float32Array(3), mode: "points" }),
      ),
    ).toThrow(/triangle geometry/);
    for (const size of [
      { x: 0, y: 1, z: 1 },
      { x: 1, y: 0, z: 1 },
      { x: 1, y: 1, z: NaN },
      { x: Infinity, y: 1, z: 1 },
    ])
      expect(() => decalGeometry(src, { size })).toThrow(/dimensions/);
  });
});
