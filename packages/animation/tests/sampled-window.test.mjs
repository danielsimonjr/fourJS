import { it, expect } from "vitest";
import { parseThreeAnimationClip, subclip } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("preserves r187 quaternion, cubic and discrete samples through chained cuts and time edits", () => {
  const r187 = recording.inOrder("preserves quaternion, cubic and discrete");

  const clip = parseThreeAnimationClip(r187("clip"));
  const window = subclip(subclip(clip, 0.25, 3.75), 0.25, 3.25);
  for (const [i, track] of window.tracks.entries()) {
    const edited = track.retime(2, 4).trim(5, 9).retime(0.5, -2);
    expect(edited.times).toEqual([0.5, 1.5, 2.5]);
    for (const t of [-2, 0.5, 0.75, 1.499999, 1.5, 1.500001, 2.125, 2.5, 5]) {
      const expected = r187("sample");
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
