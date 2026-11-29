import { Vector2, Vector3, type ColorRGBA } from "@fourjs/math";
import { describe, expect, it } from "vitest";
import { BufferGeometry, MeshSurfaceSampler } from "../src/index.js";

const positions = new Float32Array([
  0, 0, 0, 1, 0, 0, 0, 1, 0, 3, 0, 0, 5, 0, 0, 3, 2, 0,
]);

describe("mesh surface sampling", () => {
  it("uses area-weighted intervals and samples points uniformly inside indexed faces", () => {
    const g = new BufferGeometry({
      positions: positions.slice(),
      indices: new Uint16Array([0, 1, 2, 3, 4, 5]),
    });
    const sequence = [0.19, 0.25, 0.25, 0.2, 0.9, 0.6];
    const sampler = new MeshSurfaceSampler(g, () => sequence.shift()!);
    const p = new Vector3(),
      normal = new Vector3();
    expect(sampler.sample(p, { normal })).toBe(0);
    expect(p.toArray()).toEqual([0.25, 0.5, 0]);
    expect(normal.toArray()).toEqual([0, 0, 1]);
    expect(sampler.sample(p)).toBe(1);
    expect(p.x).toBeCloseTo(3.8);
    expect(p.y).toBeCloseTo(1);
  });
  it("interpolates optional streams and refreshes after mesh edits or external weights", () => {
    const g = new BufferGeometry({
      positions: positions.slice(),
      uvs: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
      normals: new Float32Array(18).fill(1),
      colors: new Float32Array(24).fill(0.5),
    });
    const weights = [0, 0, 0, 1, 1, 1];
    const sample = new MeshSurfaceSampler(g, () => 0.25, weights);
    const p = new Vector3(),
      normal = new Vector3(),
      uv = new Vector2(),
      color: ColorRGBA = [0, 0, 0, 0];
    expect(sample.sample(p, { normal, uv, color })).toBe(1);
    expect(uv.toArray()).toEqual([0.25, 0.5]);
    expect(color).toEqual([0.5, 0.5, 0.5, 0.5]);
    expect(normal.length()).toBeCloseTo(1);
    weights.fill(1, 0, 3);
    weights.fill(0, 3);
    sample.rebuild();
    expect(sample.sample(p)).toBe(0);
    g.positions[0] = 4;
    g.markDirty();
    sample.sample(p);
    expect(p.x).toBeCloseTo(1.25);
    g.dispose();
    expect(() => sample.sample(p)).toThrow();
  });
  it("rejects zero total area, invalid weights, unsupported topology and invalid randomness", () => {
    const g = new BufferGeometry({ positions });
    for (const weights of [
      [],
      [0, 0, 0, 0, 0, 0],
      [-1, 0, 0, 0, 0, 0],
      [NaN, 0, 0, 0, 0, 0],
    ])
      expect(() => new MeshSurfaceSampler(g, () => 0, weights)).toThrow();
    expect(
      () =>
        new MeshSurfaceSampler(
          new BufferGeometry({ positions: new Float32Array(9) }),
          () => 0,
        ),
    ).toThrow();
    expect(
      () =>
        new MeshSurfaceSampler(
          new BufferGeometry({ positions, mode: "points" }),
          () => 0,
        ),
    ).toThrow();
    expect(() =>
      new MeshSurfaceSampler(g, () => 1).sample(new Vector3()),
    ).toThrow();
  });
});
