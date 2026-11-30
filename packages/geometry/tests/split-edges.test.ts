import { BufferAttribute, BufferGeometry as ThreeGeometry } from "three";
import { EdgeSplitModifier } from "three/addons/modifiers/EdgeSplitModifier.js";
import { expect, it } from "vitest";
import { BufferGeometry, splitMeshEdges } from "../src/index.js";

function reference(mesh: BufferGeometry, angle: number) {
  const three = new ThreeGeometry();
  three.setAttribute("position", new BufferAttribute(mesh.positions, 3));
  if (mesh.normals)
    three.setAttribute("normal", new BufferAttribute(mesh.normals, 3));
  three.setIndex(new BufferAttribute(mesh.indices!, 1));
  return new EdgeSplitModifier().modify(three, angle, false);
}
function topology(indices: ArrayLike<number>) {
  const ids = new Map<number, number>();
  return Array.from(indices, (index) => {
    if (!ids.has(index)) ids.set(index, ids.size);
    return ids.get(index);
  });
}
function cube() {
  const mesh = new BufferGeometry({
    positions: new Float32Array([
      -1, -1, -1, 1, -1, -1, 1, 1, -1, -1, 1, -1, -1, -1, 1, 1, -1, 1, 1, 1, 1,
      -1, 1, 1,
    ]),
    indices: new Uint16Array([
      0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 2, 3, 7, 2, 7, 6, 0,
      4, 7, 0, 7, 3, 1, 2, 6, 1, 6, 5,
    ]),
  });
  mesh.computeVertexNormals();
  return mesh;
}
it("matches r187's split corner partitions and recomputed normals on a smooth indexed cube", () => {
  const mesh = cube();
  for (const angle of [0, Math.PI / 4, Math.PI / 2, Math.PI]) {
    const output = splitMeshEdges(mesh, angle, false),
      oracle = reference(mesh, angle);
    const expected = oracle.getIndex()!,
      norm = oracle.getAttribute("normal");
    expect(topology(output.indices!)).toEqual(topology(expected.array));
    expect(output.vertexCount).toBe(angle < Math.PI / 2 ? 24 : 8);
    for (let i = 0; i < output.drawCount; i++) {
      const actual = output.indices![i] * 3,
        ref = expected.getX(i);
      expect(output.normals![actual]).toBeCloseTo(norm.getX(ref), 6);
      expect(output.normals![actual + 1]).toBeCloseTo(norm.getY(ref), 6);
      expect(output.normals![actual + 2]).toBeCloseTo(norm.getZ(ref), 6);
    }
    output.dispose();
    oracle.dispose();
  }
});
it("recomputes only split base normals, including when draw offsets differ from vertex IDs", () => {
  const positions = new Float32Array([
    0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 4, 4, 4,
  ]);
  const normals = new Float32Array([
    1, 0, 0, 1, 0, 0, 0, -1, 0, 0, 0, -1, 0.2, 0.4, 0.8,
  ]);
  const colors = Float32Array.from({ length: 20 }, (_, i) => i / 20);
  const tangents = Float32Array.from({ length: 20 }, (_, i) =>
    i % 4 === 0 ? 1 : i % 4 === 3 ? (i < 8 ? 1 : -1) : 0,
  );
  const uv = Float32Array.from({ length: 10 }, (_, i) => i / 10);
  const joints = Uint16Array.from({ length: 20 }, (_, i) => i);
  const weights = Float32Array.from({ length: 20 }, (_, i) =>
    i % 4 === 0 ? 1 : 0,
  );
  const src = new BufferGeometry({
    positions,
    normals,
    colors,
    tangents,
    uvs: uv,
    uvs1: uv.slice().reverse(),
    joints,
    weights,
    positions1: positions.map((v) => v + 2),
    normals1: normals.slice(),
    extraMorphTargets: [
      { positions: positions.map((v) => v + 3), normals: normals.slice() },
    ],
    indices: new Uint16Array([2, 0, 1, 3, 1, 0]),
  });
  const out = splitMeshEdges(src, 0.25);
  expect(out.vertexCount).toBe(7);
  for (let j = 0; j < out.drawCount; j++) {
    const old = src.indices![j],
      next = out.indices![j];
    const normal = Array.from(out.normals!.slice(next * 3, next * 3 + 3));
    expect(normal).toEqual(
      old === 0 || old === 1
        ? j < 3
          ? [0, 0, 1]
          : [0, 1, 0]
        : Array.from(normals.slice(old * 3, old * 3 + 3)),
    );
    for (const [source, result, width] of [
      [src.positions, out.positions, 3],
      [colors, out.colors!, 4],
      [tangents, out.tangents!, 4],
      [uv, out.uvs!, 2],
      [src.uvs1!, out.uvs1!, 2],
      [joints, out.joints!, 4],
      [weights, out.weights!, 4],
      [src.positions1!, out.positions1!, 3],
      [normals, out.normals1!, 3],
      [
        src.extraMorphTargets![0].positions,
        out.extraMorphTargets![0].positions,
        3,
      ],
      [normals, out.extraMorphTargets![0].normals!, 3],
    ] as const) {
      expect(result.slice(next * width, (next + 1) * width)).toEqual(
        source.slice(old * width, (old + 1) * width),
      );
    }
  }
  expect(out.normals!.slice(12, 15)).toEqual(normals.slice(12, 15));
  expect(out.positions).not.toBe(src.positions);
  expect(src.indices).toEqual(new Uint16Array([2, 0, 1, 3, 1, 0]));
});
it("welds matching nonindexed vertices and preserves discontinuous UVs and zero-area corners", () => {
  const mesh = cube();
  mesh.normals = undefined;
  const src = mesh.toNonIndexed();
  const out = splitMeshEdges(src, 0);
  expect(out.vertexCount).toBe(24);
  expect(out.normals).toBeUndefined();
  src.uvs = Float32Array.from({ length: src.vertexCount * 2 }, (_, i) => i);
  expect(splitMeshEdges(src, Math.PI).vertexCount).toBe(src.vertexCount);
  const repeated = new BufferGeometry({
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    indices: new Uint16Array([0, 1, 2, 1, 1, 2]),
  });
  expect(splitMeshEdges(repeated, 0).indices).toEqual(repeated.indices);
  expect(
    splitMeshEdges(new BufferGeometry({ positions: new Float32Array() }))
      .indices,
  ).toEqual(new Uint16Array());
});
it("upgrades the index width as duplicates cross the 16-bit capacity and rejects invalid inputs", () => {
  const src = cube();
  const points = new Float32Array(65536 * 3);
  points.set(src.positions);
  const wide = splitMeshEdges(
    new BufferGeometry({ positions: points, indices: src.indices }),
    0,
  );
  expect(wide.indices).toBeInstanceOf(Uint32Array);
  expect(Math.max(...wide.indices!)).toBeGreaterThan(65535);
  for (const angle of [-1, 4, NaN])
    expect(() => splitMeshEdges(src, angle)).toThrow();
  expect(() =>
    splitMeshEdges(
      new BufferGeometry({ mode: "points", positions: new Float32Array(3) }),
    ),
  ).toThrow();
  src.dispose();
  expect(() => splitMeshEdges(src)).toThrow();
});

it("uses the largest angular group on a multiway fan with overlapping angle neighborhoods", () => {
  const points = [0, 0, 0],
    indices: number[] = [];
  for (const degrees of [-70, -30, 0, 28, 85, 128, -145]) {
    const angle = (degrees * Math.PI) / 180;
    const v = points.length / 3;
    points.push(0, 0, 1, Math.sin(angle), -Math.cos(angle), 0);
    indices.push(0, v, v + 1);
  }
  const source = new BufferGeometry({
    positions: Float32Array.from(points),
    indices: Uint16Array.from(indices),
  });
  for (const angle of [0.6, 0.85, 1.2, 2]) {
    const actual = splitMeshEdges(source, angle),
      oracle = reference(source, angle);
    expect(topology(actual.indices!)).toEqual(
      topology(oracle.getIndex()!.array),
    );
  }
});

it("welds nonindexed normal seams when rebuilding all base normals", () => {
  const source = cube().toNonIndexed();
  source.computeVertexNormals();
  const kept = splitMeshEdges(source, Math.PI);
  const rebuilt = splitMeshEdges(source, Math.PI, false);
  expect(kept.vertexCount).toBe(24);
  expect(rebuilt.vertexCount).toBe(8);
  const three = new ThreeGeometry();
  three.setAttribute("position", new BufferAttribute(source.positions, 3));
  three.setAttribute("normal", new BufferAttribute(source.normals!, 3));
  const oracle = new EdgeSplitModifier().modify(three, Math.PI, false);
  expect(topology(rebuilt.indices!)).toEqual(
    topology(oracle.getIndex()!.array),
  );
});

it.each([0.00002, 0.00008])(
  "matches r187 welding of near-coincident nonindexed corners at offset %s",
  (offset) => {
    const source = new BufferGeometry({
      positions: new Float32Array([
        0,
        0,
        0,
        1,
        0,
        0,
        0,
        1,
        0,
        1 + offset,
        0,
        0,
        1,
        1,
        0,
        offset,
        1,
        0,
      ]),
      uvs: new Float32Array([0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1]),
    });
    const three = new ThreeGeometry()
      .setAttribute("position", new BufferAttribute(source.positions, 3))
      .setAttribute("uv", new BufferAttribute(source.uvs!, 2));
    for (const seam of [false, true]) {
      if (seam) source.uvs![6] = 0.7;
      const actual = splitMeshEdges(source, Math.PI),
        ref = new EdgeSplitModifier().modify(three, Math.PI, false);
      expect(topology(actual.indices!)).toEqual(
        topology(ref.getIndex()!.array),
      );
      expect(actual.vertexCount).toBe(offset < 0.00005 ? (seam ? 5 : 4) : 6);
      for (let i = 0; i < actual.drawCount; i++) {
        const k = actual.indices![i],
          j = ref.getIndex()!.getX(i);
        expect(actual.positions[k * 3]).toBe(
          ref.getAttribute("position").getX(j),
        );
        expect(actual.uvs![k * 2]).toBe(ref.getAttribute("uv").getX(j));
      }
      expect(splitMeshEdges(source, Math.PI, true, 0).vertexCount).toBe(6);
    }
    for (const tolerance of [-1, NaN, Infinity])
      expect(() => splitMeshEdges(source, Math.PI, true, tolerance)).toThrow(
        /tolerance/,
      );
  },
);

it("keeps joint identities exact at coarse weld tolerances and tiny grids finite", () => {
  const src = new BufferGeometry({
    positions: new Float32Array([
      0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 0, 10, 0, 0, 0, 10, 0,
    ]),
    joints: new Uint16Array([
      1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ]),
    weights: Float32Array.from({ length: 24 }, (_, i) => (i % 4 === 0 ? 1 : 0)),
  });
  expect(splitMeshEdges(src, Math.PI, true, 8).vertexCount).toBe(4);
  expect(splitMeshEdges(src, Math.PI, true, Number.MIN_VALUE).vertexCount).toBe(
    4,
  );
});
