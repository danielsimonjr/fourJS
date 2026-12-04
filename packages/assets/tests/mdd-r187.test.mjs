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
  view.setUint32(0, times.length);
  view.setUint32(4, points);
  let offset = 8;
  for (const time of times) {
    view.setFloat32(offset, time);
    offset += 4;
  }
  for (const frame of frames) {
    for (const value of frame) {
      view.setFloat32(offset, value);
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
  const position = [0, 0, 0];
  for (let frame = 0; frame < morphTargets.length; frame++) {
    for (let channel = 0; channel < 3; channel++) {
      position[channel] +=
        influences[frame] * morphTargets[frame].array[channel];
    }
  }
  return { clip, morphTargets, influences, position };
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
  expect([...cache.sample(0.5, out)]).toEqual([1, 0, 0]);
  expect([...cache.sample(1, out)]).toEqual([...morphTargets[1].array]);
});
