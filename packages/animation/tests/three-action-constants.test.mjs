import { expect, it } from "vitest";
import { AnimationActionMixer, parseThreeAnimationClip } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it.each(["once", "repeat", "pingpong"])(
  "matches %s across forward loop boundaries and both blend modes",
  (mode) => {
    for (const blend of ["normal", "additive"]) {
      const steps = [0.25, 0.5, 0.375, 0.5, 0.75];
      // The clip as r187 writes it, the pose and pause state after each step,
      // the pose after a last 0.75 s step, and the pose after a zero step.
      const reference = recording(`${mode}, ${blend}`);
      const nativeTarget = { x: 7 };
      const native = new AnimationActionMixer(nativeTarget);
      const imported = parseThreeAnimationClip(reference.clip, {
        mapPath: () => "x",
      });
      const b = native.action(imported).setLoop(mode, 3).play();
      b.clampWhenFinished = true;
      for (const [i, delta] of steps.entries()) {
        native.advance(delta);
        expect(nativeTarget.x).toBeCloseTo(reference.frames[i].x, 6);
        expect(b.paused).toBe(reference.frames[i].paused);
      }
      native.advance(0.75);
      expect(b.paused).toBe(true);
      if (mode === "pingpong") {
        // On this tick r187 already samples the return leg, at offset + 1.
        // Native clamping holds the endpoint actually reached at the end of the
        // third leg, which r187 reports on its next update.
        const offset = blend === "additive" ? 7 : 0;
        expect(nativeTarget.x).toBe(offset + 5);
        expect(nativeTarget.x).not.toBe(reference.last);
        expect(nativeTarget.x).toBe(reference.settled);
      } else expect(nativeTarget.x).toBeCloseTo(reference.last, 6);
    }
  },
);
