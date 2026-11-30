import { expect, it } from "vitest";
import { BufferAttribute as NativeAttribute } from "../src/index.js";
import { Vector3 } from "@fourjs/math";
import * as T from "three";
// @ts-expect-error r187 does not publish declarations for the sculptor internals.
import { SculptorMesh } from "three/addons/misc/SculptorMesh.js";
// @ts-expect-error r187 does not publish declarations for the sculptor internals.
import * as sculptTools from "three/addons/misc/SculptorTools.js";
import {
  BufferGeometry,
  subdivideSculptGeometry,
  decimateSculptGeometry,
} from "../src/index.js";

function faceKeys(
  indices: ArrayLike<number>,
  stride: number,
  count: number,
): string[] {
  return Array.from({ length: count }, (_, face) => {
    const start = face * stride;
    const ids = [indices[start], indices[start + 1], indices[start + 2]];
    const i = ids.indexOf(Math.min(...ids));
    return [ids[i], ids[(i + 1) % 3], ids[(i + 2) % 3]].join(",");
  }).sort((a, b) => a.localeCompare(b));
}
function reference(
  source: BufferGeometry,
  center: Vector3,
  radius: number,
  edge: number,
  subdivide: boolean,
) {
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.BufferAttribute(source.positions, 3));
  geometry.setIndex(new T.BufferAttribute(source.indices!, 1));
  const mesh = new SculptorMesh();
  mesh.initFromGeometry(geometry);
  const faces = Uint32Array.from({ length: source.drawCount / 3 }, (_, i) => i);
  (subdivide ? sculptTools.subdivisionPass : sculptTools.decimationPass)(
    mesh,
    faces,
    [center.x, center.y, center.z],
    radius ** 2,
    edge ** 2,
  );
  return {
    faces: mesh.getNbTriangles(),
    faceKeys: faceKeys(mesh.getFaces(), 4, mesh.getNbTriangles()),
    vertices: mesh.getNbVertices(),
    positions: Array.from(
      mesh.getVertices().subarray(0, mesh.getNbVertices() * 3),
    ),
  };
}
function square() {
  return new BufferGeometry({
    positions: Float32Array.of(0, 0, 0, 2, 0, 0, 2, 2, 0, 0, 2, 0),
    indices: Uint16Array.of(0, 1, 2, 0, 2, 3),
    uvs: Float32Array.of(0, 0, 1, 0, 1, 1, 0, 1),
    positions1: Float32Array.of(0, 0, 1, 2, 0, 1, 2, 2, 1, 0, 2, 1),
  });
}
it("matches r187 on a shared planar edge and closes the neighboring face outside the brush", () => {
  const source = square(),
    center = new Vector3(1.6, 0.4, 0);
  source.addGroup(0, 3, 5);
  source.addGroup(3, 3, 2);
  const output = subdivideSculptGeometry(source, center, 0.1, 2.2);
  const oracle = reference(source, center, 0.1, 2.2, true);
  expect([output.drawCount / 3, output.vertexCount]).toEqual([
    oracle.faces,
    oracle.vertices,
  ]);
  expect(Array.from(output.positions.slice(12))).toEqual(
    oracle.positions.slice(12),
  );
  expect(Array.from(output.positions)).toEqual(oracle.positions);
  expect(output.vertexCount).toBe(5);
  expect(faceKeys(output.indices!, 3, output.drawCount / 3)).toEqual(
    oracle.faceKeys,
  );
  expect(Array.from(output.uvs!.slice(8))).toEqual([0.5, 0.5]);
  expect(Array.from(output.positions1!.slice(12))).toEqual([1, 1, 1]);
  expect(output.groups).toEqual([
    { start: 0, count: 6, materialIndex: 5 },
    { start: 6, count: 6, materialIndex: 2 },
  ]);
  expect(source.vertexCount).toBe(4);
  expect(
    subdivideSculptGeometry(source, new Vector3(10, 10, 0), 0.1, 0.1).indices,
  ).toEqual(source.indices);
  expect(() => subdivideSculptGeometry(source, center, 5, 1, 2)).toThrow(
    /budget/,
  );
  expect(() => subdivideSculptGeometry(source, center, 0, 1)).toThrow(/brush/);
  source.setDrawRange(1, 2);
  expect(() => decimateSculptGeometry(source, center, 1, 1)).toThrow(/range/);
});
it("collapses the same isolated short interior edge as r187 and retains the outer grid", () => {
  const p: number[] = [],
    draw: number[] = [];
  for (let y = 0; y < 5; y++)
    for (let x = 0; x < 5; x++) p.push(x === 3 && y === 2 ? 2.01 : x, y, 0);
  for (let y = 0; y < 4; y++)
    for (let x = 0; x < 4; x++) {
      const a = 5 * y + x;
      draw.push(a, a + 1, a + 6, a, a + 6, a + 5);
    }
  const source = new BufferGeometry({
    positions: Float32Array.from(p),
    indices: Uint16Array.from(draw),
  });
  const center = new Vector3(2.1, 2, 0);
  const result = decimateSculptGeometry(source, center, 2, 0.1),
    oracle = reference(source, center, 2, 0.1, false);
  expect([result.drawCount / 3, result.vertexCount]).toEqual([
    oracle.faces,
    oracle.vertices,
  ]);
  expect(result.drawCount / 3).toBe(30);
  const sortedPositions = (p: ArrayLike<number>) =>
    Array.from({ length: p.length / 3 }, (_, i) =>
      [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]].join(","),
    ).sort((a, b) => a.localeCompare(b));
  expect(sortedPositions(result.positions)).toEqual(
    sortedPositions(oracle.positions as number[]),
  );
  const fringe = new Vector3(2.0033, 1.1, 0);
  for (const [length, expected] of [
    [0.011, 30],
    [0.0101, 32],
  ]) {
    const atFringe = decimateSculptGeometry(source, fringe, 0.5, length);
    expect(atFringe.drawCount / 3).toEqual(
      reference(source, fringe, 0.5, length, false).faces,
    );
    expect(atFringe.drawCount / 3).toBe(expected);
  }
  expect(
    decimateSculptGeometry(source, new Vector3(21, 21, 0), 1, 0.1).indices,
  ).toEqual(source.indices);
  const positions = new Set(
    Array.from({ length: result.vertexCount }, (_, i) =>
      result.positions.slice(i * 3, i * 3 + 3).join(","),
    ),
  );
  for (let i = 0; i < 5; i++)
    for (const outer of [
      [i, 0, 0],
      [i, 4, 0],
      [0, i, 0],
      [4, i, 0],
    ])
      expect(positions.has(outer.join(","))).toBe(true);
});

it("validates indexed topology, custom vertex interpolation and triangle budgets", () => {
  const center = new Vector3(),
    source = square();
  expect(() => subdivideSculptGeometry(source, center, 3, 0.1, 0)).toThrow(
    /budget/,
  );
  expect(() =>
    subdivideSculptGeometry(source.toNonIndexed(), center, 3, 0.1),
  ).toThrow(/indexed/);
  new NativeAttribute(new Float32Array(4), 1).attach(source, "threshold");
  expect(() => subdivideSculptGeometry(source, center, 3, 0.5)).toThrow(
    /custom/,
  );
  source.deleteAttribute("threshold");
  new NativeAttribute(Float32Array.of(1), 1, false, "instance").attach(
    source,
    "instanceGain",
  );
  const out = subdivideSculptGeometry(source, center, 3, 0.8);
  expect(out.getAttribute("instanceGain")?.array).toEqual(Float32Array.of(1));
  source.addGroup(0, 2, 0);
  expect(() => decimateSculptGeometry(source, center, 3, 0.1)).toThrow(
    /aligned/,
  );
  const deg = new BufferGeometry({
    positions: Float32Array.of(0, 0, 0, 1, 0, 0, 2, 0, 0),
    indices: Uint16Array.of(0, 1, 2),
  });
  expect(() => decimateSculptGeometry(deg, center, 3, 1)).toThrow(
    /nondegenerate/,
  );
});

it("matches r187 signed midpoint curvature and snapshot relaxation on a folded surface", () => {
  for (const sign of [-1, 1]) {
    const source = new BufferGeometry({
      positions: Float32Array.of(0, 0, 0, 2, 0, 0, 1, 1, 0, 0, 1, sign),
      indices: Uint16Array.of(0, 1, 2, 0, 2, 3),
    });
    const center = new Vector3(1, 0.05, 0);
    const native = subdivideSculptGeometry(source, center, 0.08, 1.8),
      oracle = reference(source, center, 0.08, 1.8, true);
    expect(native.vertexCount).toBe(5);
    expect(Math.abs(native.positions[14])).toBeGreaterThan(0.01);
    expect(native.positions.length).toBe(oracle.positions.length);
    Array.from(native.positions).forEach((x, i) =>
      expect(x).toBeCloseTo(oracle.positions[i] as number, 6),
    );
  }
});
