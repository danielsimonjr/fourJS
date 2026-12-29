import { Quaternion, Vector3 } from "@fourjs/math";
import { Transform } from "@fourjs/scene";
import { describe, expect, it, vi } from "vitest";

import { AnimationClip } from "../src/clip.js";
import { AnimationController } from "../src/controller.js";
import { AnimationMixer } from "../src/mixer.js";
import {
  AnimationTrack,
  buildTransformFastPlan,
  executeTransformFastPlan,
  getRawTrackState,
  type AnimationTrackLike,
  type FastPlanSlot,
} from "../src/track.js";
import { quaternionAdapter, vector3Adapter } from "../src/values.js";

const members = ["position", "scale", "pivot", "rotation"] as const;
type Member = (typeof members)[number];
type Mode = "linear" | "step" | "cubic";
function channel(path: string, key: Member, times: number[], mode: Mode) {
  if (key === "rotation") {
    return new AnimationTrack({
      path,
      times,
      adapter: quaternionAdapter,
      interpolation: mode === "step" ? "step" : "linear",
      // Identical keys, a nontrivial slerp and an antipodal endpoint.
      values: times.map((_, i) =>
        i < 2
          ? new Quaternion()
          : new Quaternion(0, Math.sin(i), 0, Math.cos(i)),
      ),
    });
  }
  const offset = members.indexOf(key);
  return new AnimationTrack({
    path,
    times,
    adapter: vector3Adapter,
    interpolation: mode,
    values: times.map((t, i) => new Vector3(t * i + offset, i - offset, t - i)),
  });
}

function fixture(times: number[], mode: Mode, dual: boolean) {
  const target = { left: new Transform(), right: new Transform() };
  const tracks: AnimationTrackLike[] = [];
  const bindings = [];
  for (const side of dual
    ? (["left", "right"] as const)
    : (["left"] as const)) {
    for (const key of members) {
      const track = channel(`${side}.${key}`, key, times, mode);
      tracks.push(track);
      bindings.push({ key, transform: target[side], track });
    }
  }
  const clip = new AnimationClip({ name: "shared", tracks });
  return { target, bindings, clip };
}

describe("shared transform key grids", () => {
  for (const dual of [false, true]) {
    for (const mode of ["linear", "cubic", "step"] as const) {
      it(`matches independent ${mode} track samples on ${dual ? "two transforms" : "one transform"} across seeks`, () => {
        for (const times of [
          [0, 1],
          [0, 0.9, 2.1, 3],
          [0, 0.1, 0.2, 0.3, 2, 2.5, 3],
        ]) {
          const { target, bindings, clip } = fixture(times, mode, dual);
          const mixer = new AnimationMixer(target).play(clip);
          for (const t of [
            0, 0.15, 0.95, 2.04, 2.65, 2.3, 0.22, 0.08, 0.11, 0.24, 0.25, 0.28,
            3,
          ]) {
            const leftBefore = target.left.version;
            const rightBefore = target.right.version;
            mixer.seek(t);
            expect(target.left.version).toBe(leftBefore + 1);
            expect(target.right.version).toBe(rightBefore + (dual ? 1 : 0));
            for (const { key, transform, track } of bindings) {
              const actual = transform[key];
              const expected = (track as AnimationTrackLike).sample(
                t,
                key === "rotation" ? new Quaternion() : new Vector3(),
              ) as Vector3 | Quaternion;
              expect([actual.x, actual.y, actual.z]).toEqual([
                expected.x,
                expected.y,
                expected.z,
              ]);
              if (actual instanceof Quaternion)
                expect(actual.w).toBe((expected as Quaternion).w);
            }
          }
          mixer.stop();
        }
      });
    }
  }

  it("rechecks changed hooks in the mixer and controller", () => {
    for (const dual of [false, true]) {
      for (const mode of ["linear", "step"] as const) {
        for (const kind of ["mixer", "controller"]) {
          const { target, clip } = fixture([0, 1], mode, dual);
          const player =
            kind === "mixer"
              ? new AnimationMixer(target).play(clip)
              : new AnimationController({
                  target,
                  states: { idle: clip },
                }).play();
          const changed = vi.fn();
          const last = dual ? target.right : target.left;
          last.rotation.onChanged = changed;
          const before = target.left.version;
          player.advance(0.25);
          expect(changed).toHaveBeenCalledOnce();
          expect(target.left.version).toBe(before + 1);
          player.stop();
        }
      }
    }
  });

  it("does not reuse a span across unequal time grids", () => {
    const target = { left: new Transform(), right: new Transform() };
    const tracks = [
      channel("left.position", "position", [0, 1, 3], "linear"),
      channel("right.position", "position", [0, 2, 3], "linear"),
      channel("right.scale", "scale", [0, 3], "linear"),
    ];
    const clip = new AnimationClip({ name: "offset", tracks });
    new AnimationController({ target, states: { idle: clip } })
      .play()
      .advance(1.5);
    expect(target.left.position.y).toBe(1.25);
    expect(target.right.position.y).toBe(0.75);
    expect(target.right.scale.y).toBe(-0.5);
  });
});

describe("transform plan eligibility", () => {
  const tf = new Transform();
  function slot(key: Member): FastPlanSlot {
    return {
      transform: tf,
      hook: tf.position.onChanged,
      key,
      raw: getRawTrackState(channel(key, key, [0, 1], "linear")),
      claim: {},
    };
  }
  it("rejects ambiguous and incomplete plans", () => {
    expect(buildTransformFastPlan([])).toBeUndefined();
    for (const key of members) {
      const candidate = slot(key);
      expect(buildTransformFastPlan([candidate, candidate])).toBeUndefined();
    }
    const valid = slot("position");
    for (const incomplete of [
      { hook: undefined },
      { raw: undefined },
      { transform: undefined },
      { key: "unsupported" },
    ]) {
      const invalid = { ...slot("scale"), ...incomplete };
      expect(buildTransformFastPlan([invalid])).toBeUndefined();
      expect(buildTransformFastPlan([valid, invalid])).toBeUndefined();
    }
  });

  it("revokes a compiled plan when a channel loses its claim", () => {
    const candidate = slot("position");
    const plan = buildTransformFastPlan([candidate])!;
    expect(executeTransformFastPlan(plan, 0.3)).toBe(true);
    candidate.claim.onRevoke!();
    expect(plan.revoked).toBe(true);
  });
});
