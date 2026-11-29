import {
  BufferAttribute,
  BufferGeometry as ThreeGeometry,
  Triangle,
  Vector3,
} from "three";
import { SimplifyModifier } from "three/addons/modifiers/SimplifyModifier.js";
import { describe, expect, it } from "vitest";
import {
  BufferGeometry,
  heightFieldGeometry,
  simplifyGeometry,
} from "../src/index.js";

function positions(g: BufferGeometry): Vector3[] {
  return Array.from({ length: g.vertexCount }, (_, i) =>
    new Vector3().fromArray(g.positions, i * 3),
  );
}
function triangles(g: BufferGeometry): Triangle[] {
  const p = positions(g);
  return Array.from(
    { length: g.drawCount / 3 },
    (_, i) =>
      new Triangle(
        ...([0, 1, 2].map((k) => p[g.indices?.[3 * i + k] ?? 3 * i + k]) as [
          Vector3,
          Vector3,
          Vector3,
        ]),
      ),
  );
}
function topology(g: BufferGeometry) {
  const edges = new Map<string, { count: number; balance: number }>(),
    faces = new Set<string>();
  for (let i = 0; i < g.drawCount; i += 3) {
    const vs = Array.from(g.indices!.subarray(i, i + 3));
    const key = vs
      .slice()
      .sort((a, b) => a - b)
      .join();
    expect(faces.has(key)).toBe(false);
    faces.add(key);
    for (let k = 0; k < 3; k++) {
      const a = vs[k],
        b = vs[(k + 1) % 3],
        key = Math.min(a, b) + "," + Math.max(a, b);
      const e = edges.get(key) ?? { count: 0, balance: 0 };
      e.count++;
      e.balance += a < b ? 1 : -1;
      edges.set(key, e);
    }
  }
  const boundary = new Set<string>(),
    p = positions(g);
  for (const [key, e] of edges) {
    expect(e.count).toBeLessThanOrEqual(2);
    if (e.count === 2) expect(e.balance).toBe(0);
    else
      boundary.add(
        key
          .split(",")
          .map((i) => p[+i].toArray().join(","))
          .sort()
          .join("/"),
      );
  }
  return { euler: g.vertexCount - edges.size + faces.size, boundary };
}

function maximumDistance(samples: Vector3[], surface: Triangle[]): number {
  const closest = new Vector3();
  let max = 0;
  for (const p of samples) {
    let d = Infinity;
    for (const t of surface)
      d = Math.min(d, t.closestPointToPoint(p, closest).distanceToSquared(p));
    max = Math.max(max, d);
  }
  return Math.sqrt(max);
}

function ellipsoid(): BufferGeometry {
  const radial = 24,
    rings = 12,
    data: number[] = [0, 1, 0],
    indices: number[] = [];
  for (let j = 1; j < rings; j++)
    for (let k = 0; k < radial; k++) {
      const t = (Math.PI * j) / rings,
        p = (Math.PI * 2 * k) / radial;
      data.push(
        1.3 * Math.sin(t) * Math.cos(p),
        Math.cos(t),
        0.85 * Math.sin(t) * Math.sin(p),
      );
    }
  const bottom = data.length / 3;
  data.push(0, -1, 0);
  const id = (j: number, k: number) => 1 + (j - 1) * radial + (k % radial);
  for (let k = 0; k < radial; k++) {
    indices.push(0, id(1, k + 1), id(1, k));
    indices.push(bottom, id(rings - 1, k), id(rings - 1, k + 1));
    for (let j = 1; j < rings - 1; j++)
      indices.push(
        id(j, k),
        id(j, k + 1),
        id(j + 1, k),
        id(j, k + 1),
        id(j + 1, k + 1),
        id(j + 1, k),
      );
  }
  return new BufferGeometry({
    positions: new Float32Array(data),
    indices: new Uint16Array(indices),
  });
}

describe("mesh simplification", () => {
  it("reduces sampled terrain to a quarter of its faces and preserves its boundary", () => {
    const n = 25;
    const source = heightFieldGeometry({
      rows: n,
      columns: n,
      width: 8,
      depth: 8,
      heights: Array.from(
        { length: n * n },
        (_, i) =>
          0.6 * Math.sin((i % n) / 6) * Math.cos(Math.floor(i / n) / 5) +
          0.12 * Math.sin((i % n) / 3),
      ),
    });
    const target = source.drawCount / 12,
      out = simplifyGeometry(source, target);
    expect(out.drawCount / 3).toBe(target);
    const result = topology(out),
      original = topology(source);
    expect(result.euler).toBe(1);
    expect(result.boundary).toEqual(original.boundary);
    const surface = triangles(out);
    expect(surface.every((t) => t.getNormal(new Vector3()).y > 0)).toBe(true);
    expect(maximumDistance(positions(source), surface)).toBeLessThan(0.035);
    expect(
      maximumDistance(
        surface.map((t) => t.getMidpoint(new Vector3())),
        triangles(source),
      ),
    ).toBeLessThan(0.035);
    expect(simplifyGeometry(source, target).indices).toEqual(out.indices);
  });

  it("preserves closed ellipsoid topology and bounds sampled surface error", async () => {
    const source = ellipsoid(),
      out = simplifyGeometry(source, 152),
      mesh = triangles(out);
    expect(out.drawCount / 3).toBe(152);
    expect(topology(out)).toEqual({ euler: 2, boundary: new Set() });
    expect(
      mesh.every(
        (t) => t.getNormal(new Vector3()).dot(t.getMidpoint(new Vector3())) > 0,
      ),
    ).toBe(true);
    const error = maximumDistance(positions(source), mesh);
    expect(error).toBeLessThan(0.11);
    const reference = new ThreeGeometry();
    reference.setAttribute(
      "position",
      new BufferAttribute(source.positions, 3),
    );
    reference.setIndex(new BufferAttribute(source.indices!, 1));
    const result = await new SimplifyModifier().modify(
      reference,
      Math.floor(source.vertexCount * (1 - 152 / (source.drawCount / 3))),
    );
    const refGeometry = new BufferGeometry({
      positions: Float32Array.from(result.getAttribute("position").array),
      indices: Uint32Array.from(result.getIndex()!.array),
    });
    expect(
      Math.abs(refGeometry.drawCount / 3 - out.drawCount / 3),
    ).toBeLessThanOrEqual(4);
    const referenceError = maximumDistance(
      positions(source),
      triangles(refGeometry),
    );
    expect(error).toBeLessThan(1.25 * referenceError);
    result.dispose();
    reference.dispose();
  });

  it("preserves all source vertex streams and duplicated chart seams", () => {
    const a = heightFieldGeometry({
      rows: 6,
      columns: 6,
      width: 4,
      depth: 4,
      heights: new Float32Array(36),
    });
    const positions = new Float32Array(
      [...a.positions, ...a.positions].map((v, i) =>
        i >= a.positions.length && i % 3 === 0 ? v + 4 : v,
      ),
    );
    const count = positions.length / 3;
    const uv = new Float32Array([...a.uvs!, ...a.uvs!]);
    const secondUvs = new Float32Array(uv.map((v) => 0.25 + v * 0.5));
    const positions1 = positions.map(
      (v, i) => v + (i % 3 === 1 ? 0.01 * i : 0),
    );
    const weights = Float32Array.from({ length: count * 4 }, (_, i) =>
      i % 4 === 0 ? 1 : 0,
    );
    const joints = Uint16Array.from({ length: count * 4 }, (_, i) =>
      i % 4 === 0 ? Math.floor(i / 4) % 3 : 0,
    );
    const tangents = weights.slice();
    for (let i = 0; i < count; i++) tangents[i * 4 + 3] = i < 36 ? 1 : -1;
    const colors = weights.map((_, i) => i / count / 4);
    const source = new BufferGeometry({
      positions,
      uvs: uv,
      uvs1: secondUvs,
      tangents,
      colors,
      joints,
      weights,
      positions1,
      extraMorphTargets: [{ positions: positions.map((v) => v + 0.3) }],
      indices: new Uint16Array([
        ...a.indices!,
        ...a.indices!.map((v) => v + 36),
      ]),
    });
    const expanded = source.toNonIndexed(),
      out = simplifyGeometry(expanded, 72);
    expect(out.drawCount / 3).toBe(72);
    const seam = Array.from({ length: out.vertexCount }, (_, i) => i).filter(
      (i) => out.positions[i * 3] === 2,
    );
    expect(seam).toHaveLength(12);
    expect(new Set(seam.map((i) => out.uvs![i * 2]))).toEqual(new Set([0, 1]));
    for (let i = 0; i < out.vertexCount; i++) {
      const original = Math.round(out.colors![i * 4] * count);
      expect([...out.positions.subarray(3 * i, 3 * i + 3)]).toEqual([
        ...positions.subarray(3 * original, 3 * original + 3),
      ]);
      for (const [actual, expected, width] of [
        [out.positions1!, positions1, 3],
        [
          out.extraMorphTargets![0].positions,
          source.extraMorphTargets![0].positions,
          3,
        ],
        [out.uvs!, uv, 2],
        [out.uvs1!, secondUvs, 2],
        [out.tangents!, tangents, 4],
        [out.weights!, weights, 4],
        [out.joints!, joints, 4],
      ] as const)
        expect([...actual.subarray(i * width, (i + 1) * width)]).toEqual([
          ...expected.subarray(original * width, (original + 1) * width),
        ]);
    }
  });

  it("keeps a shared nonmanifold junction and separates its two incident fans", () => {
    const rows = 7,
      single = heightFieldGeometry({
        rows,
        columns: rows,
        heights: new Float32Array(rows * rows),
      }),
      center = 24;
    const p = [...single.positions];
    const mapped = Array.from({ length: single.vertexCount }, (_, i) => {
      if (i === center) return center;
      const next = p.length / 3;
      p.push(
        single.positions[i * 3],
        single.positions[i * 3 + 2],
        -single.positions[i * 3 + 1],
      );
      return next;
    });
    const source = new BufferGeometry({
      positions: new Float32Array(p),
      indices: Uint16Array.from([
        ...single.indices!,
        ...single.indices!.map((i) => mapped[i]),
      ]),
    });
    const out = simplifyGeometry(source, 80);
    expect(out.drawCount / 3).toBe(80);
    const vertices = positions(out),
      junction = vertices.findIndex((p) => p.lengthSq() === 0);
    expect(junction).toBeGreaterThanOrEqual(0);
    expect(
      triangles(out).every(
        (t) =>
          [t.a, t.b, t.c].every((p) => p.y === 0) ||
          [t.a, t.b, t.c].every((p) => p.z === 0),
      ),
    ).toBe(true);
    expect(topology(out).euler).toBe(1);
  });
  it("returns the achievable topology and rejects invalid input", () => {
    const t = new BufferGeometry({
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    });
    expect(simplifyGeometry(t, 0).drawCount).toBe(3);
    expect(
      simplifyGeometry(
        new BufferGeometry({ positions: new Float32Array(9) }),
        0,
      ).drawCount,
    ).toBe(0);
    expect(
      simplifyGeometry(new BufferGeometry({ positions: new Float32Array() }), 0)
        .vertexCount,
    ).toBe(0);
    for (const n of [-1, 1.5, Infinity])
      expect(() => simplifyGeometry(t, n)).toThrow(/count/);
    expect(() =>
      simplifyGeometry(
        new BufferGeometry({ positions: new Float32Array(3), mode: "points" }),
        1,
      ),
    ).toThrow(/triangles/);
    t.dispose();
    expect(() => simplifyGeometry(t, 0)).toThrow(/disposed/);
  });
});
