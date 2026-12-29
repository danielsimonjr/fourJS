import { describe, expect, it } from "vitest";

import {
  BufferAttribute,
  BufferGeometry,
  CpuMorphing,
  CpuSkinning,
} from "../src/index.js";

function source(normals = true): BufferGeometry {
  return new BufferGeometry({
    indices: new Uint16Array([0, 0, 0]),
    positions: new Float32Array([1, 2, 3]),
    normals: normals ? new Float32Array([1, 1, 0]) : undefined,
    joints: new Uint16Array([0, 1, 0, 0]),
    weights: new Float32Array([0.25, 0.75, 0, 0]),
  });
}
function palette(): Float32Array {
  return new Float32Array([
    1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0,
    0, 1, 0, 4, 8, 12, 1,
  ]);
}

describe("CPU skinning", () => {
  it("resynchronizes groups, draw limits and named inputs on cached poses", () => {
    const bind = source();
    const field = new BufferAttribute(new Float32Array([0.5]), 1);
    bind.setAttribute("brightness", field);
    bind.drawRange.instanceCount = 3;
    bind.addGroup(0, 3, 2);
    const skin = new CpuSkinning(bind);
    const out = skin.update(palette());
    expect(out.getAttribute("brightness")).toBe(field);
    expect(out.drawRange.instanceCount).toBe(3);
    expect(out.groups).toEqual(bind.groups);
    expect(out.groups[0]).not.toBe(bind.groups[0]);
    const version = out.version;
    bind.clearGroups();
    delete bind.drawRange.instanceCount;
    bind.setDrawRange(0, 0);
    skin.update(palette());
    expect(out.groups).toEqual([]);
    expect(out.drawRange).toEqual({ start: 0, count: 0 });
    expect(out.version).toBe(version);
    bind.deleteAttribute("brightness");
    skin.update(palette());
    expect(out.getAttribute("brightness")).toBeUndefined();
    skin.dispose();
    bind.dispose();
  });

  it("recovers a cached morph pose after weight, consumer and source edits", () => {
    const bind = source();
    const field = new BufferAttribute(new Float32Array([42]), 1);
    bind.setAttribute("label", field);
    bind.tangents = new Float32Array([1, 0, 0, -1]);
    bind.positions1 = new Float32Array([5, 2, 3]);
    bind.tangents1 = new Float32Array([0, 1, 0]);
    bind.extraMorphTargets = [
      {
        positions: new Float32Array([1, 6, 3]),
        tangents: new Float32Array([0, 0, 1]),
      },
    ];
    const morph = new CpuMorphing(bind);
    const weights = new Float32Array([0.5, 0.25]);
    const out = morph.update(weights);
    expect([...out.positions]).toEqual([3, 3, 3]);
    expect([...out.tangents!]).toEqual([0.25, 0.5, 0.25, -1]);
    const version = out.version;
    expect(morph.update(weights).version).toBe(version);
    weights[1] = 0.5;
    expect([...morph.update(weights).positions]).toEqual([3, 4, 3]);
    out.deleteAttribute("label");
    expect(morph.update(weights).getAttribute("label")).toBe(field);
    expect([...morph.update(new Float32Array([1])).positions]).toEqual([
      5, 2, 3,
    ]);
    expect(() => morph.update(new Float32Array([Infinity]))).toThrow(/finite/);
    out.dispose();
    const next = morph.update(weights);
    expect(next).not.toBe(out);
    bind.markDirty();
    expect(morph.update(weights)).not.toBe(next);
    expect(next.disposed).toBe(true);
    morph.dispose();
    bind.dispose();
    expect(() => morph.update(weights)).toThrow(/disposed/);
  });

  it("preserves reflected tangent handedness with and without an authored normal", () => {
    for (const hasNormals of [true, false]) {
      const bind = source(hasNormals);
      bind.normals?.set([0, 0, 1]);
      bind.tangents = new Float32Array([1, 0, 1, -1]);
      bind.weights!.set([0, 0, 0, 1]);
      const skin = new CpuSkinning(bind);
      const pose = palette();
      pose[0] = -1;
      const result = skin.update(pose);
      expect(result.tangents![0]).toBeCloseTo(hasNormals ? -1 : -Math.SQRT1_2);
      expect(result.tangents![2]).toBeCloseTo(hasNormals ? 0 : Math.SQRT1_2);
      expect(result.tangents![3]).toBe(1);
      pose.fill(0);
      expect([...skin.update(pose).tangents!]).toEqual([0, 0, 0, -1]);
      skin.dispose();
      bind.dispose();
    }
  });
  it("blends absolute morph positions and normals before skinning and invalidates on weight-only edits", () => {
    const bind = source();
    bind.positions1 = new Float32Array([3, 2, 3]);
    bind.normals1 = new Float32Array([1, -1, 0]);
    bind.extraMorphTargets = [
      {
        positions: new Float32Array([1, 4, 3]),
        normals: new Float32Array([-1, 1, 0]),
      },
    ];
    // x becomes -y and y becomes x for both joints.
    const pose = new Float32Array([
      0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, -1, 0, 0, 0,
      0, 0, 1, 0, 0, 0, 0, 1,
    ]);
    const skin = new CpuSkinning(bind);
    const weights = new Float32Array([0.5, 0.25]);
    const out = skin.update(pose, weights);
    expect([...out.positions]).toEqual([-2.5, 2, 3]);
    expect(out.normals?.[0]).toBe(0);
    expect(out.normals?.[1]).toBe(1);
    expect(out.positions1).toBeUndefined();
    expect(out.extraMorphTargets).toBeUndefined();
    const version = out.version;
    skin.update(pose, weights);
    expect(out.version).toBe(version);
    weights[0] = 0;
    expect([...skin.update(pose, weights).positions]).toEqual([-2.5, 1, 3]);
    expect([...skin.update(pose).positions]).toEqual([-2, 1, 3]);
    expect(() => skin.update(pose, new Float32Array([NaN]))).toThrow(TypeError);
    expect([...out.positions]).toEqual([-2, 1, 3]);
    expect([...bind.positions]).toEqual([1, 2, 3]);
  });
  it("blends in joint order, preserves bind data, reuses output, updates bounds", () => {
    const bind = source();
    const skin = new CpuSkinning(bind);
    const result = skin.update(palette());
    expect(Array.from(result.positions)).toEqual([4, 8, 12]);
    expect(Array.from(bind.positions)).toEqual([1, 2, 3]);
    expect(result.joints).toBeUndefined();
    expect(result.weights).toBeUndefined();
    result.computeBounds();
    const version = result.version;
    const pose = palette();
    pose[28] = 8;
    expect(skin.update(pose)).toBe(result);
    expect(result.positions[0]).toBe(7);
    expect(result.version).toBeGreaterThan(version);
    result.computeBounds();
    expect(result.bounds.min.x).toBe(7);
    skin.dispose();
    skin.dispose();
    expect(bind.disposed).toBe(false);
    expect(() => skin.update(pose)).toThrow(TypeError);
  });

  it("inverse-transposes and normalizes normals under nonuniform and reflected scale", () => {
    const bind = source();
    bind.weights!.set([1, 0, 0, 0]);
    const skin = new CpuSkinning(bind);
    const pose = palette();
    pose[0] = -2;
    skin.update(pose);
    expect(skin.geometry.normals![0]).toBeCloseTo(-1 / Math.sqrt(5));
    expect(skin.geometry.normals![1]).toBeCloseTo(2 / Math.sqrt(5));
    pose.fill(0);
    skin.update(pose);
    expect(Array.from(skin.geometry.normals!)).toEqual([0, 0, 0]);
  });

  it("works without normals and does not normalize authored weights", () => {
    const bind = source(false);
    bind.weights!.set([2, 0, 0, 0]);
    const skin = new CpuSkinning(bind);
    skin.update(palette());
    expect(Array.from(skin.geometry.positions)).toEqual([2, 4, 6]);
    expect(skin.geometry.normals).toBeUndefined();
  });

  it("has a fixed same-runtime 600-step byte golden and never accumulates deformation", () => {
    const skin = new CpuSkinning(source());
    const pose = palette();
    let hash = 2166136261;
    for (let step = 0; step < 600; step += 1) {
      pose[28] = step / 8;
      skin.update(pose);
      for (const byte of new Uint8Array(skin.geometry.positions.buffer)) {
        hash = Math.imul(hash ^ byte, 16777619) >>> 0;
      }
    }
    expect(hash).toBe(2239294215); // independently derived from [1 + 3*step/32, 8, 12]
  });

  it("refuses missing, changed and disposed source layouts", () => {
    expect(
      () =>
        new CpuSkinning(
          new BufferGeometry({
            indices: new Uint16Array([0, 0, 0]),
            positions: new Float32Array(3),
          }),
        ),
    ).toThrow(TypeError);
    const bind = source();
    const skin = new CpuSkinning(bind);
    bind.normals = undefined;
    expect(() => skin.update(palette())).toThrow(TypeError);
    bind.normals = new Float32Array(3);
    bind.joints = undefined;
    expect(() => skin.update(palette())).toThrow(TypeError);
    bind.dispose();
    expect(() => skin.update(palette())).toThrow(TypeError);
  });

  it("rejects invalid palettes and mutated weights before output changes", () => {
    const bind = source();
    const skin = new CpuSkinning(bind);
    for (const pose of [
      new Float32Array(),
      new Float32Array(17),
      palette().fill(NaN),
      new Float32Array(16),
    ]) {
      expect(() => skin.update(pose)).toThrow(TypeError);
    }
    bind.weights![3] = Infinity;
    expect(() => skin.update(palette())).toThrow(TypeError);
    expect(Array.from(skin.geometry.positions)).toEqual([1, 2, 3]);
  });
});

describe("CPU skinning skip-when-unchanged", () => {
  it("returns early for an identical palette without bumping version", () => {
    const skin = new CpuSkinning(source());
    const out = skin.update(palette());
    const version = out.version;
    out.positions[0] = 99; // sentinel: a re-skin would overwrite it
    expect(skin.update(palette())).toBe(out);
    expect(out.version).toBe(version);
    expect(out.positions[0]).toBe(99);
  });

  it("re-skins when one palette element changes", () => {
    const skin = new CpuSkinning(source());
    const out = skin.update(palette());
    const version = out.version;
    const pose = palette();
    pose[31] = 1;
    pose[29] = 9;
    skin.update(pose);
    expect(out.version).toBeGreaterThan(version);
    expect(out.positions[1]).not.toBe(8);
  });

  it("re-skins when the source is marked dirty (bind data edit)", () => {
    const bind = source();
    const skin = new CpuSkinning(bind);
    const out = skin.update(palette());
    const version = out.version;
    bind.positions[0] = 5;
    bind.markDirty();
    skin.update(palette());
    expect(out.version).toBeGreaterThan(version);
    expect(out.positions[0]).toBe(8);
  });

  it("re-skins when a consumer edited the output and marked it dirty", () => {
    const skin = new CpuSkinning(source());
    const out = skin.update(palette());
    const skinned = out.positions[0];
    out.positions[0] = 123;
    out.markDirty();
    skin.update(palette());
    expect(out.positions[0]).toBe(skinned);
  });

  it("re-skins when the palette length changes", () => {
    const skin = new CpuSkinning(source());
    const out = skin.update(palette());
    const version = out.version;
    const longer = new Float32Array(48);
    longer.set(palette());
    skin.update(longer);
    expect(out.version).toBeGreaterThan(version);
  });
});

it("passes raw palette direction transforms to a shader-specific pose without requiring normal or tangent streams", () => {
  const bind = source(false);
  let vertices = 0;
  const pose = new CpuSkinning(
    bind,
    (_matrix, vertex, normal, outNormal, tangent, outTangent) => {
      expect(vertex).toBe(0);
      expect([normal, outNormal, tangent, outTangent]).toEqual([
        undefined,
        undefined,
        undefined,
        undefined,
      ]);
      vertices++;
    },
  );
  try {
    pose.update(palette());
    expect(vertices).toBe(1);
  } finally {
    pose.dispose();
    bind.dispose();
  }
});
