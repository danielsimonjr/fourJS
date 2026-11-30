import { it, expect } from "vitest";
import * as THREE from "three";
import { parseThreeAnimationClip, subclip } from "../src/index.js";

it("preserves r187 quaternion, cubic and discrete samples through chained cuts and time edits", () => {
  const keys = [0, 1, 2, 3, 4];
  const tracks = [
    new THREE.QuaternionKeyframeTrack(
      ".quaternion",
      keys,
      [0, 0, 0, 1, 0, 1, 0, 0, 0, -0.6, 0, 0.8, 0, 0, 0, 1, 0, 0, 1, 0],
    ),
    new THREE.NumberKeyframeTrack(
      ".scale[x]",
      keys,
      [0, 7, -2, 4, 1],
      THREE.InterpolateSmooth,
    ),
    new THREE.NumberKeyframeTrack(
      ".scale[y]",
      keys,
      [3, 1, 4, 2, 5],
      THREE.InterpolateDiscrete,
    ),
  ];
  const original = new THREE.AnimationClip("mixed", 4, tracks);
  const clip = parseThreeAnimationClip(THREE.AnimationClip.toJSON(original));
  const window = subclip(subclip(clip, 0.25, 3.75), 0.25, 3.25);
  for (const [i, track] of window.tracks.entries()) {
    const oracle = tracks[i].createInterpolant();
    const edited = track.retime(2, 4).trim(5, 9).retime(0.5, -2);
    expect(edited.times).toEqual([0.5, 1.5, 2.5]);
    for (const t of [-2, 0.5, 0.75, 1.499999, 1.5, 1.500001, 2.125, 2.5, 5]) {
      const expected = oracle.evaluate(Math.max(1, Math.min(3, t + 0.5)));
      const value = edited.sample(t, edited.adapter.clone(edited.values[0]));
      if (i === 0) {
        const dot =
          value.x * expected[0] +
          value.y * expected[1] +
          value.z * expected[2] +
          value.w * expected[3];
        expect(Math.abs(dot)).toBeCloseTo(1, 5);
      } else expect(value).toBeCloseTo(expected[0], 5);
    }
    const singleton = edited.trim(1, 1.25);
    expect(singleton.times).toEqual([0.5]);
    expect(
      singleton.sample(20, singleton.adapter.clone(singleton.values[0])),
    ).toEqual(singleton.values[0]);
    expect(() => edited.trim(2, 1)).toThrow(/ordered/);
    expect(() => edited.retime(0)).toThrow(/positive/);
    expect(() => edited.retime(1, Number.MAX_VALUE)).toThrow(/increasing/);
  }
});
