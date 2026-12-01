import { expect, it } from "vitest";
import { Vector3 } from "@fourjs/math";
import {
  VoxelConeTracer,
  type VoxelMipLevel,
  type VoxelIrradianceVolume,
} from "../src/index.js";

function field(
  width: number,
  height = width,
  depth = width,
  values = [0.5, 0.25, 1, 1],
): VoxelMipLevel {
  const data = new Float32Array(width * height * depth * 4);
  for (let i = 0; i < data.length; i += 4) data.set(values, i);
  return { width, height, depth, data };
}
const base = field(4),
  mip = field(2);
const volume: VoxelIrradianceVolume = {
  boundsMin: [0, 0, 0],
  voxelSize: 1,
  opacity: [base, mip],
};
const o = new Vector3(0, 2, 2),
  d = new Vector3(1, 0, 0);
it("integrates per-axis opacity with step-size correction and optional distance-weighted AO", () => {
  const t = new VoxelConeTracer(volume, { stepScale: 1 });
  const opts = { tanHalfAngle: 0, maxDistance: 3 };
  expect(t.trace(o, d, opts)).toEqual({
    color: new Vector3(),
    alpha: 0.75,
    ao: 0,
  });
  expect(t.trace(o, d, { ...opts, aoDistance: 0 }).ao).toBe(0.75);
  expect(t.trace(o, d, { ...opts, aoDistance: 1 }).ao).toBeCloseTo(0.375);
  expect(
    t.trace(new Vector3(-2, 2, 2), d, { tanHalfAngle: 0, maxDistance: 1 })
      .alpha,
  ).toBe(0);
  expect(t.trace(o, new Vector3(-1, 0, 0), opts).alpha).toBe(0);
  expect(t.trace(new Vector3(2, 0, 2), new Vector3(0, 1, 0), opts).alpha).toBe(
    0.4375,
  );
  expect(
    new VoxelConeTracer(volume, { maxSteps: 1 }).trace(o, d, opts).alpha,
  ).toBeCloseTo(1 - Math.sqrt(0.5));
});

it("interpolates authored mips, divides premultiplied radiance by its weight, and observes live data", () => {
  const fine = field(4, 4, 4, [0.2, 0.4, 0.8, 0.5]),
    coarse = field(2, 2, 2, [0.6, 0.1, 0.2, 0.5]);
  const t = new VoxelConeTracer(
    { ...volume, radiance: [fine, coarse] },
    { maxSteps: 1, stepScale: 1 },
  );
  const cone = t.trace(o, d, { tanHalfAngle: Math.SQRT1_2 });
  expect(cone.alpha).toBeCloseTo(0.5);
  expect(cone.color.x).toBeCloseTo(0.4);
  expect(cone.color.y).toBeCloseTo(0.25);
  fine.data.fill(0);
  expect(t.trace(o, d, { tanHalfAngle: 0 }).color.length()).toBe(0);
});

it("selects the signed directional blocks and blends them without neighboring block leakage", () => {
  const dirs = field(12, 2, 2);
  for (let i = 0; i < dirs.data.length; i += 4)
    dirs.data.set([Math.floor(((i / 4) % 12) / 2) / 5, 1, 0, 1], i);
  const tracer = new VoxelConeTracer(
    { ...volume, radiance: [field(4)], directionalRadiance: [dirs] },
    { maxSteps: 1, stepScale: 1 },
  );
  for (let i = 0; i < 6; i++) {
    const origin = new Vector3(2, 2, 2),
      dir = new Vector3().setComponent(Math.floor(i / 2), i % 2 ? -1 : 1);
    const cone = tracer.trace(origin, dir, { tanHalfAngle: 1 });
    expect(cone.color.x / cone.alpha).toBeCloseTo(i / 5);
  }
  const sample = tracer.irradianceSampler(4),
    result = new Vector3();
  sample(new Vector3(1.5, 0, 1.5), new Vector3(0, 1, 0), 0, result);
  expect(result.y).toBeGreaterThan(0);
});

it("refuses malformed mip fields and invalid cone inputs before sampling", () => {
  for (const invalid of [
    { ...volume, opacity: [] },
    { ...volume, voxelSize: 0 },
    { ...volume, boundsMin: [0, NaN, 1] },
    { ...volume, opacity: [{ ...base, width: 1.5 }] },
    { ...volume, opacity: [base, { ...mip, data: new Float32Array(0) }] },
    { ...volume, radiance: [base] },
    { ...volume, opacity: [mip, mip, mip, mip] },
    { ...volume, directionalRadiance: [mip] },
    { ...volume, radiance: [base], directionalRadiance: [mip] },
  ])
    expect(
      () => new VoxelConeTracer(invalid as VoxelIrradianceVolume),
    ).toThrow();
  for (const opts of [{ stepScale: -1 }, { maxSteps: 0 }, { maxSteps: 1.5 }])
    expect(() => new VoxelConeTracer(volume, opts)).toThrow();
  const tracer = new VoxelConeTracer(volume);
  expect(() => tracer.irradianceSampler(0)).toThrow();
  expect(() => tracer.irradianceSampler(2, -1)).toThrow();
  expect(() => tracer.trace(o, new Vector3(), { tanHalfAngle: 0 })).toThrow();
  for (const opts of [
    { tanHalfAngle: -1 },
    { tanHalfAngle: 0, maxDistance: -1 },
    { tanHalfAngle: 0, aoDistance: NaN },
  ])
    expect(() => tracer.trace(o, d, opts)).toThrow();
});

it("marches only to the visible surface and reports the first occupied snapped voxel", () => {
  const fine = field(4, 4, 4, [0, 0, 0, 0]),
    radiance = field(4, 4, 4, [0, 0, 0, 0]);
  const p = 4 * (2 + 4 * (2 + 4 * 2));
  fine.data.set([0.25, 0.5, 0.75, 1], p);
  radiance.data.set([0.2, 0.4, 0.6, 0.5], p);
  const t = new VoxelConeTracer({
    ...volume,
    opacity: [fine, mip],
    radiance: [radiance, mip],
  });
  const origin = new Vector3(-1, 2.25, 2.25),
    endpoint = new Vector3(4, 2.25, 2.25),
    out = new Vector3();
  t.debugSampler("opacity")(origin, endpoint, out);
  expect(out.toArray()).toEqual([0.25, 0.5, 0.75]);
  t.debugSampler("radiance")(origin, endpoint, out);
  expect(out.x).toBeCloseTo(0.4);
  expect(out.z).toBeCloseTo(1.2);
  t.debugSampler("opacity", 1)(origin, endpoint, out);
  expect(out.x).toBe(0.5);
  t.debugSampler("opacity")(origin, new Vector3(1, 2.25, 2.25), out);
  expect(out.lengthSq()).toBe(0);
  new VoxelConeTracer(volume).debugSampler("radiance")(origin, endpoint, out);
  expect(out.lengthSq()).toBe(0);
  expect(() => t.debugSampler("opacity", 2)).toThrow(RangeError);
});
