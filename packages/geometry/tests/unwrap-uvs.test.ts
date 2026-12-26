import { Matrix4 } from "@fourjs/math";
import { expect, it } from "vitest";
import {
  BufferGeometry,
  unwrapUVs,
  torusGeometry,
  type UvAtlas,
  liveGeometryCount,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

interface Unwrapped {
  faceCharts: Int32Array;
  sourceVertices: Uint32Array;
  texelsPerUnit: number;
}

function square() {
  return new BufferGeometry({
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]),
    indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
    uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
  });
}
// Rasterize strict triangle interiors to simulate writing a square lightmap.
function occupancy(atlas: UvAtlas) {
  const n = atlas.resolution,
    coverage = new Uint8Array(n * n);
  let overlaps = 0;
  for (const { geometry: g, faceCharts } of atlas.meshes) {
    const uv = g[atlas.attribute]!,
      idx = g.indices!;
    for (let f = 0; f < faceCharts.length; f++) {
      if (faceCharts[f] < 0) continue;
      const pts = [0, 1, 2].map((k) => [
        uv[2 * idx[f * 3 + k]] * n,
        uv[2 * idx[f * 3 + k] + 1] * n,
      ]);
      const bounds = atlas.charts[faceCharts[f]];
      for (const [x, y] of pts) {
        expect(x).toBeGreaterThanOrEqual(bounds.x + atlas.padding - 0.0001);
        expect(y).toBeGreaterThanOrEqual(bounds.y + atlas.padding - 0.0001);
        expect(x).toBeLessThanOrEqual(
          bounds.x + bounds.width - atlas.padding + 0.0001,
        );
        expect(y).toBeLessThanOrEqual(
          bounds.y + bounds.height - atlas.padding + 0.0001,
        );
      }
      const minX = Math.floor(Math.min(...pts.map((p) => p[0]))),
        maxX = Math.ceil(Math.max(...pts.map((p) => p[0]))),
        minY = Math.floor(Math.min(...pts.map((p) => p[1]))),
        maxY = Math.ceil(Math.max(...pts.map((p) => p[1])));
      for (let y = minY; y < maxY; y++)
        for (let x = minX; x < maxX; x++) {
          if (
            pts.every((p, k) => {
              const q = pts[(k + 1) % 3];
              return (
                (q[0] - p[0]) * (y + 0.5 - p[1]) -
                  (q[1] - p[1]) * (x + 0.5 - p[0]) >
                1e-7
              );
            })
          ) {
            if (coverage[y * n + x]++) overlaps++;
          }
        }
    }
  }
  expect(overlaps).toBe(0);
  return coverage.reduce((a, b) => a + b, 0) / (n * n);
}
it("matches r187 chart topology and density on planes and provides a rasterizable padded atlas", () => {
  const mesh = square();
  const opts = { resolution: 64, padding: 3 };
  const atlas = unwrapUVs(mesh, opts)!,
    oracle = reference<Unwrapped>("plane");
  expect(atlas.meshes[0].faceCharts).toEqual(oracle.faceCharts);
  expect(atlas.meshes[0].sourceVertices).toEqual(oracle.sourceVertices);
  expect(atlas.texelsPerUnit).toBeCloseTo(oracle.texelsPerUnit, 4);
  expect(occupancy(atlas)).toBeGreaterThan(0.7);
  expect(mesh.uvs1).toBeUndefined();
  expect(atlas.meshes[0].geometry.uvs).toEqual(mesh.uvs);
});
it("packs disjoint world-scaled inputs with a common texel density and negotiates an oversized request", () => {
  const mesh = square(),
    inputs = [
      { geometry: mesh },
      { geometry: mesh, transform: new Matrix4().makeScale(2, 2, 1) },
    ];
  const atlas = unwrapUVs(inputs, {
    resolution: 128,
    padding: 2,
    texelsPerUnit: 12,
  })!;
  expect(atlas.texelsPerUnit).toBe(12);
  expect(atlas.charts.map((c) => c.width)).toEqual([17, 29]);
  expect(occupancy(atlas)).toBeGreaterThan(0.03);
  const fit = unwrapUVs(inputs, {
    resolution: 64,
    padding: 2,
    texelsPerUnit: 1000,
  })!;
  expect(fit.texelsPerUnit).toBeLessThan(64);
  expect(occupancy(fit)).toBeGreaterThan(0.25);
  expect(unwrapUVs(inputs, { resolution: 8, padding: 3 })).toBeNull();
});
it("remaps skin, tangent, morph and primary UV streams at a folded indexed seam", () => {
  const p = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]);
  const tangents = new Float32Array([
    1, 0, 0, 1, 1, 0, 0, -1, 0, 1, 0, 1, 0, 1, 0, -1,
  ]);
  const mesh = new BufferGeometry({
    positions: p,
    indices: new Uint16Array([0, 1, 2, 0, 3, 1]),
    positions1: p.map((x) => x + 1),
    normals1: p.slice(),
    extraMorphTargets: [{ positions: p.map((x) => x - 1), normals: p.slice() }],
    tangents,
    joints: Uint16Array.from({ length: 16 }, (_, i) => i),
    weights: Float32Array.from({ length: 16 }, (_, i) => (i % 4 === 0 ? 1 : 0)),
    uvs: new Float32Array(8),
  });
  const a = unwrapUVs(mesh, { resolution: 64, padding: 2 })!,
    r = a.meshes[0];
  expect(r.geometry.vertexCount).toBe(6);
  expect(a.charts).toHaveLength(2);
  for (let i = 0; i < 6; i++) {
    const src = r.sourceVertices[i];
    for (const [original, result, width] of [
      [mesh.positions, r.geometry.positions, 3],
      [mesh.positions1!, r.geometry.positions1!, 3],
      [mesh.normals1!, r.geometry.normals1!, 3],
      [
        mesh.extraMorphTargets![0].positions,
        r.geometry.extraMorphTargets![0].positions,
        3,
      ],
      [mesh.tangents!, r.geometry.tangents!, 4],
      [mesh.joints!, r.geometry.joints!, 4],
      [mesh.weights!, r.geometry.weights!, 4],
      [mesh.uvs!, r.geometry.uvs!, 2],
    ] as const)
      expect(result.slice(i * width, (i + 1) * width)).toEqual(
        original.slice(src * width, (src + 1) * width),
      );
  }
  expect(occupancy(a)).toBeGreaterThan(0.15);
});
it("parameterizes curved normal charts and handles overlapping or collapsed authored UVs", () => {
  const torus = torusGeometry({
    radius: 1,
    tubeRadius: 0.3,
    radialSegments: 8,
    tubularSegments: 16,
  });
  const settings = { resolution: 192, padding: 1, mode: "normal" as const };
  const a = unwrapUVs(torus, settings)!,
    ref = reference<Unwrapped>("curved torus");
  expect(a.warnings.excludedFaces).toBe(0);
  expect(a.meshes[0].faceCharts).toEqual(ref.faceCharts);
  expect(occupancy(a)).toBeGreaterThan(0.2);
  const sq = square();
  sq.uvs!.fill(0);
  const repair = unwrapUVs(sq, {
    resolution: 48,
    padding: 1,
    useInputUVs: true,
    attribute: "uvs",
  })!;
  expect(repair.warnings.excludedFaces).toBe(0);
  expect(occupancy(repair)).toBeGreaterThan(0.7);
  sq.uvs = new Float32Array([0, 0, 0, 1, 1, 1, 1, 0]);
  expect(
    unwrapUVs(sq, { ...settings, useInputUVs: true })!.charts,
  ).toHaveLength(1);
});
it("excludes degenerate faces, rejects invalid settings and accepts empty geometry", () => {
  const mesh = square();
  mesh.indices = new Uint16Array([0, 1, 2, 0, 0, 1]);
  const a = unwrapUVs(mesh)!;
  expect(a.warnings.excludedFaces).toBe(1);
  expect(a.meshes[0].faceCharts[1]).toBe(-1);
  const g = a.meshes[0].geometry;
  expect(g.uvs1!.slice(g.indices![3] * 2, g.indices![3] * 2 + 2)).toEqual(
    g.uvs1!.slice(g.indices![4] * 2, g.indices![4] * 2 + 2),
  );
  expect(unwrapUVs([])?.texelsPerUnit).toBe(0);
  expect(
    unwrapUVs(new BufferGeometry({ positions: new Float32Array(9) }))!.warnings
      .excludedFaces,
  ).toBe(1);
  expect(() => unwrapUVs(mesh, { resolution: 3 })).toThrow();
  expect(() => unwrapUVs(mesh, { padding: 512 })).toThrow();
  expect(() => unwrapUVs(mesh, { texelsPerUnit: -1 })).toThrow();
  expect(() =>
    unwrapUVs([{ geometry: mesh, positions: new Float32Array(3) }]),
  ).toThrow();
  expect(() =>
    unwrapUVs([{ geometry: mesh, positions: mesh.positions.map(() => NaN) }]),
  ).toThrow();
  const projective = new Matrix4();
  projective.elements[3] = 1;
  expect(() =>
    unwrapUVs([{ geometry: mesh, transform: projective }]),
  ).toThrow();
  mesh.dispose();
  expect(() => unwrapUVs(mesh)).toThrow();
});

it("splits a folded-over spiral ribbon into nonoverlapping charts", () => {
  const positions: number[] = [],
    indices: number[] = [];
  for (let i = 0; i <= 20; i++) {
    const a = (i * Math.PI) / 6,
      z = i * 0.0005;
    for (const r of [1, 2]) positions.push(r * Math.cos(a), r * Math.sin(a), z);
    if (i > 0) {
      const v = 2 * i;
      indices.push(v - 2, v - 1, v + 1, v - 2, v + 1, v);
    }
  }
  const ribbon = new BufferGeometry({
    positions: Float32Array.from(positions),
    indices: Uint16Array.from(indices),
  });
  const atlas = unwrapUVs(ribbon, { resolution: 128, padding: 1 })!;
  expect(atlas.charts.length).toBeGreaterThan(1);
  expect(atlas.warnings.excludedFaces).toBe(0);
  expect(occupancy(atlas)).toBeGreaterThan(0.15);
});
it("drops charts collapsed by Float32 packing while preserving subtexel diagnostics", () => {
  const mesh = square();
  const atlas = unwrapUVs(
    [
      { geometry: mesh },
      { geometry: mesh, transform: new Matrix4().makeScale(1e-12, 1e-12, 1) },
    ],
    { resolution: 64, padding: 2, texelsPerUnit: 20 },
  )!;
  expect(atlas.charts).toHaveLength(1);
  expect(atlas.warnings.excludedFaces).toBe(2);
  expect(atlas.meshes[1].faceCharts).toEqual(new Int32Array([-1, -1]));
  const tiny = unwrapUVs(
    [{ geometry: mesh, transform: new Matrix4().makeScale(0.001, 0.001, 1) }],
    { resolution: 64, texelsPerUnit: 1 },
  )!;
  expect(tiny.warnings.tinyFaces).toBe(2);
  mesh.uvs!.fill(0);
  const repaired = unwrapUVs(mesh, {
    mode: "normal",
    useInputUVs: true,
    resolution: 64,
    padding: 1,
  })!;
  expect(repaired.warnings.excludedFaces).toBe(0);
  expect(occupancy(repaired)).toBeGreaterThan(0.15);
});

it("releases earlier output meshes when a later source contains an invalid edited attribute", () => {
  const a = square(),
    b = square();
  b.colors = new Float32Array(16);
  b.colors[0] = Infinity;
  const before = liveGeometryCount();
  expect(() => unwrapUVs([{ geometry: a }, { geometry: b }])).toThrow();
  expect(liveGeometryCount()).toBe(before);
});

it("preserves independent material groups, draw range and instance count through remapping", () => {
  const source = square();
  source.addGroup(0, 6, 2);
  source.addGroup(3, 3, 0);
  source.setDrawRange(3, 3);
  source.drawRange.instanceCount = 2;
  const output = unwrapUVs(source)!.meshes[0].geometry;
  expect(output.groups).toEqual(source.groups);
  expect(output.groups[0]).not.toBe(source.groups[0]);
  expect(output.drawRange).toEqual(source.drawRange);
  expect(output.drawRange).not.toBe(source.drawRange);
  output.dispose();
  source.dispose();
});
