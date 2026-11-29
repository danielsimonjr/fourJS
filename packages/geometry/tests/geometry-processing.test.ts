import { tessellateMesh } from "../src/tessellate-mesh.js";
import { mergeVertices } from "../src/merge-vertices.js";
import { describe, expect, it } from "vitest";

import { BufferGeometry, geometryMemoryBytes } from "../src/index.js";

describe("longest-edge triangle tessellation", () => {
  it("bisects the longest edge and interpolates UV, skin and absolute morph data", () => {
    const positions = new Float32Array([0, 0, 0, 4, 0, 0, 2, 1, 0]);
    const g = new BufferGeometry({
      positions,
      uvs: new Float32Array([0, 0, 1, 0, 0.5, 1]),
      indices: new Uint16Array([0, 1, 2]),
      positions1: positions,
      extraMorphTargets: [{ positions }],
      joints: new Uint16Array([2, 0, 0, 0, 3, 0, 0, 0, 2, 0, 0, 0]),
      weights: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]),
    });
    const mesh = tessellateMesh(g, 3, 3, 2);
    expect(mesh.vertexCount).toBe(6);
    expect([...mesh.positions.slice(3, 6)]).toEqual([2, 0, 0]);
    expect([...mesh.uvs!.slice(2, 4)]).toEqual([0.5, 0]);
    expect([...mesh.joints!.slice(4, 8)]).toEqual([2, 3, 0, 0]);
    expect([...mesh.weights!.slice(4, 8)]).toEqual([0.5, 0.5, 0, 0]);
    expect(mesh.extraMorphTargets![0].positions).toEqual(mesh.positions);
    expect(() => tessellateMesh(g, 1, 5, 2)).toThrow(RangeError);
    mesh.dispose();
    g.dispose();
  });
  it("preserves orientation regardless of which edge is longest and accepts zero subdivision", () => {
    for (const vertices of [
      [2, 1, 0, 0, 0, 0, 4, 0, 0],
      [4, 0, 0, 2, 1, 0, 0, 0, 0],
    ]) {
      const g = new BufferGeometry({ positions: new Float32Array(vertices) });
      const mesh = tessellateMesh(g, 3, 1);
      mesh.computeVertexNormals();
      expect([...mesh.normals!].filter((_, i) => i % 3 === 2)).toEqual(
        Array(6).fill(1),
      );
      const unchanged = tessellateMesh(g, 1, 0);
      expect(unchanged.positions).toEqual(g.positions);
      expect(() => tessellateMesh(g, 0)).toThrow(RangeError);
      mesh.dispose();
      unchanged.dispose();
      g.dispose();
      expect(() => tessellateMesh(g)).toThrow(RangeError);
    }
  });
});

describe("BufferGeometry processing", () => {
  it("accumulates face area at shared vertices and clears unused and degenerate normals", () => {
    const g = new BufferGeometry({
      positions: new Float32Array([
        0, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0, 1, 10, 10, 10,
      ]),
      indices: new Uint16Array([0, 1, 2, 0, 3, 1, 2, 2, 2]),
    });
    const before = geometryMemoryBytes();
    g.computeVertexNormals();
    const normals = g.normals!;
    expect(g.version).toBe(1);
    expect(geometryMemoryBytes() - before).toBe(normals.byteLength);
    expect(normals).toEqual(
      new Float32Array([
        0,
        1 / Math.sqrt(5),
        2 / Math.sqrt(5),
        0,
        1 / Math.sqrt(5),
        2 / Math.sqrt(5),
        0,
        0,
        1,
        0,
        1,
        0,
        0,
        0,
        0,
      ]),
    );
    normals.fill(87);
    g.computeVertexNormals();
    expect(g.normals).toBe(normals);
    expect(g.version).toBe(2);
    expect(normals.at(-1)).toBe(0);
    expect(g.bounds.max.x).toBe(10);
    g.dispose();
  });

  it("generates independent face normals for unindexed triangles at extreme scales", () => {
    const g = new BufferGeometry({
      positions: new Float32Array([
        0, 0, 0, 1e30, 0, 0, 0, 1e30, 0, 0, 0, 0, 0, 1e-30, 0, 1e-30, 0, 0, 0,
        0, 0, 0, 0, 0, 0, 0, 0,
      ]),
    });
    g.computeVertexNormals();
    expect(g.normals).toEqual(
      new Float32Array([
        0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, 0, 0, 0,
        0, 0, 0, 0,
      ]),
    );
    g.dispose();
  });

  it("normalizes authored normals in place and tolerates absent and zero normals", () => {
    const g = new BufferGeometry({ positions: new Float32Array(9) });
    g.normalizeNormals();
    expect(g.version).toBe(0);
    const normals = new Float32Array([3, 4, 0, 0, 0, 0, 0, -2, 0]);
    g.normals = normals;
    g.normalizeNormals();
    expect(g.normals).toBe(normals);
    expect(normals).toEqual(new Float32Array([0.6, 0.8, 0, 0, 0, 0, 0, -1, 0]));
    expect(g.version).toBe(2);
    g.dispose();
  });

  it("expands all vertex, skin and morph streams in index order with independent storage", () => {
    const stream = (width: number) =>
      Float32Array.from({ length: 4 * width }, (_, i) => i + 1);
    const g = new BufferGeometry({
      positions: stream(3),
      normals: stream(3),
      uvs: stream(2),
      colors: stream(4),
      joints: Uint16Array.from(stream(4)),
      weights: stream(4),
      positions1: stream(3),
      normals1: stream(3),
      extraMorphTargets: [
        { positions: stream(3), normals: stream(3) },
        { positions: stream(3) },
      ],
      indices: new Uint32Array([2, 1, 0, 0, 2, 1]),
    });
    const result = g.toNonIndexed();
    expect(result.indices).toBeUndefined();
    expect(result.vertexCount).toBe(6);
    expect(result.bounds.max.x).toBe(7);
    expect(g.bounds.max.x).toBe(10);
    for (const [key, width] of [
      ["positions", 3],
      ["normals", 3],
      ["uvs", 2],
      ["colors", 4],
      ["joints", 4],
      ["weights", 4],
      ["positions1", 3],
      ["normals1", 3],
    ] as const) {
      const input = g[key]!;
      const output = result[key]!;
      expect(output.constructor).toBe(input.constructor);
      expect(Array.from(output)).toEqual(
        Array.from(g.indices!).flatMap((i) =>
          Array.from(input.slice(i * width, (i + 1) * width)),
        ),
      );
      expect(output.buffer).not.toBe(input.buffer);
    }
    const morphs = result.extraMorphTargets!;
    expect(morphs[0].positions).toEqual(result.positions);
    expect(morphs[0].normals).toEqual(result.normals);
    expect(morphs[1].positions).toEqual(result.positions);
    expect(morphs[1].normals).toBeUndefined();
    expect(morphs[0].positions.buffer).not.toBe(
      g.extraMorphTargets![0].positions.buffer,
    );
    expect(result.version).toBe(0);
    expect(g.version).toBe(0);
    expect(result.toNonIndexed()).toBe(result);
    result.dispose();
    g.dispose();
  });

  it("preserves line topology, rejects line normal generation and detects disposed input", () => {
    const g = new BufferGeometry({
      positions: new Float32Array(9),
      indices: new Uint16Array([1, 0]),
      mode: "lines",
    });
    expect(() => g.computeVertexNormals()).toThrow("triangle");
    const line = g.toNonIndexed();
    expect(line.mode).toBe("lines");
    expect(line.vertexCount).toBe(2);
    expect(line.normals).toBeUndefined();
    expect(line.extraMorphTargets).toBeUndefined();
    line.dispose();
    g.dispose();
    expect(() => g.computeVertexNormals()).toThrow("disposed");
    expect(() => g.toNonIndexed()).toThrow("disposed");
  });
});

describe("mesh vertex welding", () => {
  it("preserves draw order, UV seams and distinct absolute morph poses", () => {
    const pos = new Float32Array([
      0, 0, 0, 1, 0, 0, 0, 1, 0, 0.00001, 0, 0, 1, 0, 0, 0, 1, 0,
    ]);
    const morph = pos.slice();
    morph[15] = 2;
    const g = new BufferGeometry({
      positions: pos,
      uvs: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 0.5, 0, 0, 1]),
      positions1: pos,
      extraMorphTargets: [{ positions: morph }],
    });
    const compact = mergeVertices(g);
    expect(compact.indices).toEqual(new Uint16Array([0, 1, 2, 0, 3, 4]));
    expect(compact.vertexCount).toBe(5);
    const exact = mergeVertices(g, 0);
    expect(exact.vertexCount).toBe(6);
    const again = mergeVertices(compact);
    expect(again.indices).toEqual(compact.indices);
    expect(again.positions).not.toBe(compact.positions);
    expect([...again.extraMorphTargets![0].positions.slice(-3)]).toEqual([
      2, 1, 0,
    ]);
    for (const geometry of [again, exact, compact, g]) geometry.dispose();
  });
  it("keeps different joint IDs distinct and checks tolerance and lifetime", () => {
    const g = new BufferGeometry({
      mode: "points",
      positions: new Float32Array(6),
      joints: new Uint16Array([1, 0, 0, 0, 2, 0, 0, 0]),
      weights: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0]),
    });
    const merged = mergeVertices(g, 10);
    expect(merged.vertexCount).toBe(2);
    expect(() => mergeVertices(g, -1)).toThrow(RangeError);
    merged.dispose();
    g.dispose();
    expect(() => mergeVertices(g)).toThrow(TypeError);
  });
});
