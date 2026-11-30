import { Vector2, Vector3, type ColorRGBA } from "@fourjs/math";
import * as Three from "three";
import { MeshSurfaceSampler as ReferenceSampler } from "three/addons/math/MeshSurfaceSampler.js";
import { describe, expect, it } from "vitest";
import {
  BufferAttribute,
  Float16BufferAttribute,
  BufferGeometry,
  MeshSurfaceSampler,
} from "../src/index.js";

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
  it("changes weighting and randomness on an existing sampler and retains valid weights after rejection", () => {
    const g = new BufferGeometry({ positions: positions.slice() });
    g.setAttribute(
      "first",
      new BufferAttribute(new Float32Array([1, 1, 1, 0, 0, 0]), 1),
    );
    const sampler = new MeshSurfaceSampler(g, () => 0.5);
    const p = new Vector3();
    expect(sampler.sample(p)).toBe(1);
    expect(sampler.setWeights("first").sample(p)).toBe(0);
    expect(() => sampler.setWeights("missing")).toThrow();
    g.markDirty();
    expect(sampler.sample(p)).toBe(0);
    expect(sampler.setWeights().sample(p)).toBe(1);
    expect(sampler.setRandomGenerator(() => 0.1).sample(p)).toBe(0);
    expect(p.x).toBeCloseTo(0.1);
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

it("weights faces by the decoded first component and tracks attribute revisions", () => {
  const g = new BufferGeometry({ positions });
  const p = new Vector3();
  const density = new Float16BufferAttribute(
    new Uint16Array([
      0, 0x3c00, 0, 0x3c00, 0, 0x3c00, 0x3c00, 0, 0x3c00, 0, 0x3c00, 0,
    ]),
    2,
  );
  g.setAttribute("density", density);
  const sampler = new MeshSurfaceSampler(g, () => 0.5, "density");
  expect(sampler.sample(p)).toBe(1);
  for (let i = 0; i < 6; i++) density.array[2 * i] = i < 3 ? 0x4c00 : 0x3c00;
  density.markDirty();
  expect(sampler.sample(p)).toBe(0);
  g.setAttribute(
    "density",
    new BufferAttribute(new Uint8Array([0, 0, 0, 255, 255, 255]), 1, true),
  );
  expect(sampler.sample(p)).toBe(1);
  g.deleteAttribute("density");
  expect(() => sampler.sample(p)).toThrow(/per-vertex/);
  g.setAttribute(
    "density",
    new BufferAttribute(new Float32Array(6), 1, false, "instance"),
  );
  expect(() => sampler.sample(p)).toThrow(/per-vertex/);
});

it.each([true, false])(
  "matches r187 weighted surface draws with indexed=%s",
  (indexed) => {
    const indices = indexed ? new Uint16Array([5, 3, 4, 2, 0, 1]) : undefined;
    const normals = indexed ? positions.map((x, i) => x + (i % 3)) : undefined;
    const colors = Float32Array.from({ length: 24 }, (_, i) => i / 24);
    const uvs = Float32Array.from({ length: 12 }, (_, i) => i / 12);
    const density = new Float32Array([1, 2, 3, 3, 2, 4]);
    const native = new BufferGeometry({
      positions,
      normals,
      indices,
      colors,
      uvs,
    });
    native.setAttribute("density", new BufferAttribute(density, 1));
    const geometry = new Three.BufferGeometry();
    geometry.setAttribute("position", new Three.BufferAttribute(positions, 3));
    geometry.setAttribute("color", new Three.BufferAttribute(colors, 4));
    geometry.setAttribute("uv", new Three.BufferAttribute(uvs, 2));
    geometry.setAttribute("density", new Three.BufferAttribute(density, 1));
    if (indices) geometry.setIndex(new Three.BufferAttribute(indices, 1));
    if (normals)
      geometry.setAttribute("normal", new Three.BufferAttribute(normals, 3));
    const reference = new ReferenceSampler(new Three.Mesh(geometry));
    const random = () => {
      let state = 37;
      return () =>
        (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    };
    if (
      !("setRandomGenerator" in reference) ||
      typeof reference.setRandomGenerator !== "function"
    )
      throw new Error("Expected the r187 random generator hook");
    reference.setRandomGenerator(random());
    reference.setWeightAttribute("density").build();
    const sampler = new MeshSurfaceSampler(native, random(), "density");
    const p = new Vector3(),
      normal = new Vector3(),
      uv = new Vector2(),
      color: ColorRGBA = [0, 0, 0, 0];
    const rp = new Three.Vector3(),
      rn = new Three.Vector3(),
      ru = new Three.Vector2(),
      rc = new Three.Color();
    const faces = new Set<number>();
    for (let draw = 0; draw < 64; draw++) {
      faces.add(sampler.sample(p, { normal, uv, color }));
      reference.sample(rp, rn, rc, ru);
      const actual = [
        ...p.toArray(),
        ...normal.toArray(),
        ...uv.toArray(),
        ...color.slice(0, 3),
      ];
      const expected = [
        ...rp.toArray(),
        ...rn.toArray(),
        ...ru.toArray(),
        ...rc.toArray(),
      ];
      actual.forEach((value, i) => expect(value).toBeCloseTo(expected[i], 10));
    }
    expect(faces.size).toBe(2);
  },
);
