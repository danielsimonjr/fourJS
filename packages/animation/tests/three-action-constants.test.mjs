import { expect, it } from "vitest";
import * as T from "three";
import { AnimationActionMixer, parseThreeAnimationClip } from "../src/index.js";

it.each([
  ["once", T.LoopOnce],
  ["repeat", T.LoopRepeat],
  ["pingpong", T.LoopPingPong],
])(
  "matches %s across forward loop boundaries and both blend modes",
  (mode, loop) => {
    for (const blend of [
      T.NormalAnimationBlendMode,
      T.AdditiveAnimationBlendMode,
    ]) {
      const refTarget = Object.assign(new T.Object3D(), { x: 7 });
      const nativeTarget = { x: 7 };
      const ref = new T.AnimationMixer(refTarget);
      const native = new AnimationActionMixer(nativeTarget);
      const clip = new T.AnimationClip(
        "clip",
        1,
        [new T.NumberKeyframeTrack(".x", [0, 1], [1, 5], T.InterpolateLinear)],
        blend,
      );
      const imported = parseThreeAnimationClip(clip.toJSON(), {
        mapPath: () => "x",
      });
      const a = ref.clipAction(clip).setLoop(loop, 3).play();
      const b = native.action(imported).setLoop(mode, 3).play();
      a.clampWhenFinished = b.clampWhenFinished = true;
      for (const delta of [0.25, 0.5, 0.375, 0.5, 0.75]) {
        native.advance(delta);
        ref.update(delta);
        expect(nativeTarget.x).toBeCloseTo(refTarget.x, 6);
        expect(b.paused).toBe(a.paused);
      }
      native.advance(0.75);
      ref.update(0.75);
      expect(b.paused).toBe(true);
      expect(a.paused).toBe(true);
      if (mode === "pingpong") {
        // On this tick r187 already samples the return leg. Native clamping
        // holds the endpoint actually reached at the end of the third leg.
        const offset = blend === T.AdditiveAnimationBlendMode ? 7 : 0;
        expect(nativeTarget.x).toBe(offset + 5);
        expect(refTarget.x).toBe(offset + 1);
        ref.update(0);
        expect(refTarget.x).toBe(nativeTarget.x);
      } else expect(nativeTarget.x).toBeCloseTo(refTarget.x, 6);
    }
  },
);
