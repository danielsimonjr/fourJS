import { expect, it } from "vitest";
import { AnimationMixer, LoopOnce, Object3D } from "three";
import { MDDLoader } from "three/addons/loaders/MDDLoader.js";
import { createMddLoader, parseMdd } from "../src/index.js";

/**
 * Encodes the big-endian LightWave MDD layout r187 `MDDLoader.parse` reads
 * (`node_modules/three/examples/jsm/loaders/MDDLoader.js`): one `uint32` frame
 * count, one `uint32` point count, `frames` `float32` times, then
 * `frames * points * 3` `float32` XYZ coordinates per frame.
 */
function buildMdd(times, frames, points = 1) {
  const stride = points * 3;
  const view = new DataView(
    new ArrayBuffer(8 + 4 * (times.length + times.length * stride)),
  );
  // DataView uses big-endian byte order, matching r187 `MDDLoader.parse`.
  view.setUint32(0, times.length, false);
  view.setUint32(4, points, false);
  let offset = 8;
  for (const time of times) {
    view.setFloat32(offset, time, false);
    offset += 4;
  }
  for (const frame of frames) {
    for (const value of frame) {
      view.setFloat32(offset, value, false);
      offset += 4;
    }
  }
  return view.buffer;
}

/**
 * Samples the r187 morph-target clip with its own `AnimationMixer`.
 *
 * r187 `MDDLoader.parse` encodes each authored frame as one morph target and
 * builds a `.morphTargetInfluences` `NumberKeyframeTrack` whose value array is
 * the identity matrix `values[totalFrames * i + i] = 1`, so at keyframe `i`
 * the influence of morph target `i` is 1 and every other influence is 0.
 * Linear interpolation between those keyframes gives influence
 * `(1 - w, w)` between frames, exactly the mix of absolute positions an
 * animated mesh renders: with `morphTargetsRelative` false the
 * `morphtarget_vertex` chunk computes
 * `transformed *= (1 - sum(influences)) + sum(influence * morphTarget)`, and
 * the MDD sum of influences is always 1, so the base position contributes
 * nothing and the rendered position is the influence-weighted sum of the
 * stored morph positions.
 *
 * `LoopOnce` with `clampWhenFinished` holds the last keyframe: the default
 * `LoopRepeat` wraps a sample at exactly `clip.duration` back to frame 0,
 * which would report frame 0's pose for `t = 1`.
 *
 * Positions are mixed two ways:
 * - `position` is JS Number accumulation of `influence * morph[i]`, the same
 *   arithmetic as r187 `Mesh.getVertexPosition` (`src/objects/Mesh.js`) after
 *   `PropertyMixer` writes influences into a Float64Array
 *   (`src/animation/PropertyMixer.js`, default/`number` branch). fourJS
 *   `sample` must match this exactly.
 * - `positionFloat32` writes the same terms into a `Float32Array` with `+=`.
 *   That store is the test helper's (and a GPU morph buffer's) rounding, not
 *   r187's CPU mixer. On the non-uniform probe it differs by one binary32 ulp
 *   (~1.2e-7 relative). Compare it with that relative tolerance, never by
 *   changing fourJS to round through float32.
 */
function sampleR187(bytes, time) {
  const { clip, morphTargets } = new MDDLoader().parse(bytes);
  const root = new Object3D();
  root.morphTargetInfluences = new Array(morphTargets.length).fill(0);
  const mixer = new AnimationMixer(root);
  const action = mixer.clipAction(clip);
  action.setLoop(LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  mixer.setTime(time);
  const influences = [...root.morphTargetInfluences];
  const stride = morphTargets[0].count * 3;
  const position = Array.from({ length: stride }, () => 0);
  const positionFloat32 = new Float32Array(stride);
  for (let frame = 0; frame < morphTargets.length; frame++) {
    const array = morphTargets[frame].array;
    const weight = influences[frame];
    for (let channel = 0; channel < stride; channel++) {
      position[channel] += weight * array[channel];
      positionFloat32[channel] += weight * array[channel];
    }
  }
  return {
    clip,
    morphTargets,
    influences,
    position,
    positionFloat32: [...positionFloat32],
  };
}

/** Relative ~1.2e-7: one IEEE-754 binary32 ulp of a unit-scale value. */
const FLOAT32_RELATIVE = 1.2e-7;

function expectWithinFloat32Relative(actual, expected) {
  expect(actual).toHaveLength(expected.length);
  for (let i = 0; i < actual.length; i++) {
    const scale = Math.max(Math.abs(expected[i]), Math.abs(actual[i]), 1);
    expect(Math.abs(actual[i] - expected[i])).toBeLessThanOrEqual(
      FLOAT32_RELATIVE * scale,
    );
  }
}

/** Copies every point's XYZ at `time` from a fourJS `MddAsset`. */
function sampleFour(cache, time, out) {
  const stride = cache.pointCount * 3;
  if (!out || out.length !== stride) out = new Float32Array(stride);
  cache.sample(time, out);
  return [...out];
}

// Two frames, one point: the point rests at the origin for t = 0 and slides
// to (2, 0, 0) for t = 1. All values are exact in float32, so every
// comparison below is an exact `toEqual`.
const bytes = buildMdd(
  [0, 1],
  [
    [0, 0, 0],
    [2, 0, 0],
  ],
);

it("matches r187's clip duration, morph-target count and point count", async () => {
  const cache = parseMdd(bytes);
  const { clip, morphTargets } = new MDDLoader().parse(bytes);
  // r187 `MDDLoader.parse` ends the clip at `times[times.length - 1]`;
  // fourJS carries the same duration as the last parsed timestamp.
  const fourDuration = cache.times[cache.times.length - 1];
  expect(fourDuration).toBe(clip.duration);
  expect(clip.duration).toBe(1);
  expect(morphTargets.length).toBe(cache.times.length);
  expect(morphTargets[0].count).toBe(cache.pointCount);
  expect(cache.pointCount).toBe(1);
});

it("matches r187's stored morph positions frame by frame", async () => {
  const cache = parseMdd(bytes);
  const { morphTargets } = new MDDLoader().parse(bytes);
  // Both readers keep the absolute XYZ coordinates; fourJS `copyFrame` and
  // the r187 `morph_i` `BufferAttribute` array must be the same numbers.
  expect([...cache.copyFrame(0)]).toEqual([...morphTargets[0].array]);
  expect([...cache.copyFrame(1)]).toEqual([...morphTargets[1].array]);
  expect([...cache.copyFrame(0)]).toEqual([0, 0, 0]);
  expect([...cache.copyFrame(1)]).toEqual([2, 0, 0]);
});

it("matches r187's sampled position at t = 0, 0.5 and 1", async () => {
  const cache = parseMdd(bytes);
  const out = new Float32Array(3);
  // t = 0: the first keyframe's influence is 1, the position is the origin.
  const atStart = sampleR187(bytes, 0);
  expect(atStart.influences).toEqual([1, 0]);
  expect(atStart.position).toEqual([0, 0, 0]);
  expect([...cache.sample(0, out)]).toEqual(atStart.position);
  // t = 0.5: r187 interpolates the influences to (0.5, 0.5), so the rendered
  // point is (1, 0, 0) — a real mix, not a copy of the t = 0 pose.
  const midway = sampleR187(bytes, 0.5);
  expect(midway.influences).toEqual([0.5, 0.5]);
  expect(midway.position).toEqual([1, 0, 0]);
  expect([...cache.sample(0.5, out)]).toEqual([1, 0, 0]);
  expect([...cache.sample(0.5, out)]).not.toEqual([...cache.sample(0, out)]);
  // t = 1: with the loop clamped the last keyframe's influence is 1 and the
  // point reaches (2, 0, 0).
  const atEnd = sampleR187(bytes, 1);
  expect(atEnd.influences).toEqual([0, 1]);
  expect(atEnd.position).toEqual([2, 0, 0]);
  expect([...cache.sample(1, out)]).toEqual([2, 0, 0]);
});

it("matches r187 when loaded through createMddLoader", async () => {
  const cache = await createMddLoader().load(new Response(bytes), "pose.mdd");
  const { clip, morphTargets } = new MDDLoader().parse(bytes);
  expect(cache.times[cache.times.length - 1]).toBe(clip.duration);
  expect(morphTargets[0].count).toBe(cache.pointCount);
  const out = new Float32Array(3);
  expect([...cache.sample(0, out)]).toEqual([...morphTargets[0].array]);
  const midway = sampleR187(bytes, 0.5);
  expect([...cache.sample(0.5, out)]).toEqual(midway.position);
  expectWithinFloat32Relative(
    [...cache.sample(0.5, out)],
    midway.positionFloat32,
  );
  expect([...cache.sample(0.5, out)]).toEqual([1, 0, 0]);
  expect([...cache.sample(1, out)]).toEqual([...morphTargets[1].array]);
});

// Three frames and two points with non-uniform timestamps: a sampler that
// assumes uniform spacing or only the first point would pass the two-frame case
// above but fails here.
const nonUniformBytes = buildMdd(
  [0, 0.25, 1],
  [
    [0, 0, 0, 10, 0, 0],
    [1, 0, 0, 11, 0, 0],
    [3, 0, 0, 13, 0, 0],
  ],
  2,
);

it("matches r187 on duration for non-uniform frame times (not frame count)", () => {
  const cache = parseMdd(nonUniformBytes);
  const { clip } = new MDDLoader().parse(nonUniformBytes);
  expect(cache.times.length).toBe(3);
  expect(clip.duration).toBe(1);
  expect(cache.times[cache.times.length - 1]).toBe(clip.duration);
  expect(clip.duration).not.toBe(cache.times.length);
});

it("samples between non-uniform frames on both points against r187", () => {
  const cache = parseMdd(nonUniformBytes);
  const out = new Float32Array(6);
  // Between authored frames 1 (t = 0.25) and 2 (t = 1) at t = 0.5:
  // influence weight w = (0.5 - 0.25) / (1 - 0.25) = 1/3.
  const reference = sampleR187(nonUniformBytes, 0.5);
  expect(reference.influences[0]).toBe(0);
  expect(reference.influences[1]).toBeCloseTo(2 / 3, 12);
  expect(reference.influences[2]).toBeCloseTo(1 / 3, 12);
  // CPU mix at t = 0.5: w = 1/3 between frames at 0.25 and 1.
  // Point 0: (2/3)*1 + (1/3)*3 = 5/3; point 1: (2/3)*11 + (1/3)*13 = 35/3.
  // `sample` writes into a Float32Array, so the stored value is one
  // binary32 rounding of that float64 lerp (`Math.fround`), not a second
  // two-term accumulation.
  const cpu = [Math.fround(5 / 3), 0, 0, Math.fround(35 / 3), 0, 0];
  expect(sampleFour(cache, 0.5, out)).toEqual(cpu);
  expectWithinFloat32Relative(sampleFour(cache, 0.5, out), reference.position);
  expectWithinFloat32Relative(
    sampleFour(cache, 0.5, out),
    reference.positionFloat32,
  );
  // The helper's Float32Array `+=` is where ~1.2e-7 appears; fourJS must not
  // be rewritten to match that store bit-for-bit.
  expect(reference.positionFloat32).not.toEqual(reference.position);
  expect(sampleFour(cache, 0.5, out)).not.toEqual(sampleFour(cache, 0.25, out));
  expect(sampleFour(cache, 0.5, out)).not.toEqual(sampleFour(cache, 0, out));
  // Point 1 must move independently of point 0 (not only the first triplet).
  expect(reference.position[3]).toBeGreaterThan(reference.position[0]);
});

it("matches r187 header layout byte-for-byte on the counts and times", () => {
  const view = new DataView(nonUniformBytes);
  expect(view.getUint32(0, false)).toBe(3);
  expect(view.getUint32(4, false)).toBe(2);
  expect(view.getFloat32(8, false)).toBe(0);
  expect(view.getFloat32(12, false)).toBe(0.25);
  expect(view.getFloat32(16, false)).toBe(1);
  const { morphTargets, clip } = new MDDLoader().parse(nonUniformBytes);
  expect(clip.tracks[0].times).toEqual(new Float32Array([0, 0.25, 1]));
  expect(morphTargets.length).toBe(3);
  expect(morphTargets[1].array).toEqual(new Float32Array([1, 0, 0, 11, 0, 0]));
});
