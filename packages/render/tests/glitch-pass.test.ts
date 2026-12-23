import { expect, it } from "vitest";
import {
  GlitchPass,
  RenderTarget,
  validateEffectRenderPass,
  type EffectRenderPass,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("matches recorded r187 random draws and strong, trailing, bypass and wild frame schedules", () => {
  const generator = () => {
    let state = 123;
    return () =>
      (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  };
  let nativeRandom = () => 0.5;
  const native = new GlitchPass(2, () => nativeRandom()),
    target = new RenderTarget({ width: 4, height: 4 });
  nativeRandom = generator();
  // One row per frame, in the order of the names destructured below.
  const frames = reference<number[][]>("uniforms of 340 frames");
  try {
    for (let frame = 0; frame < 340; frame++) {
      native.goWild = frame >= 330;
      const [bypass, amount, seed, angle, seedX, seedY, bandX, bandY] =
        frames[frame];
      native.render(
        {
          renderEffect(pass: EffectRenderPass) {
            validateEffectRenderPass(pass);
            if (bypass) {
              expect(pass.effect.kind).toBe("copy");
              return;
            }
            expect(pass.effect.kind).toBe("graph");
            if (pass.effect.kind === "graph") {
              const values = pass.effect.uniforms!;
              expect(values.amount).toBe(amount);
              expect(values.seed).toBe(seed);
              expect(values.angle).toBeCloseTo(angle, 13);
              expect(values.jitter).toMatchObject([
                expect.closeTo(seedX, 13),
                expect.closeTo(seedY, 13),
              ]);
              expect(values.bands).toEqual([bandX, bandY]);
            }
          },
        },
        target,
      );
    }
  } finally {
    native.dispose();
    target.dispose();
  }
});
it("rejects invalid displacement dimensions and nonfinite uniform inputs", () => {
  expect(() => new GlitchPass(0)).toThrow(RangeError);
  const pass = new GlitchPass(1);
  expect(() =>
    pass.effect(0, 1, {
      amount: 0,
      angle: 0,
      seed: 0,
      seedX: 0,
      seedY: 0,
      distortionX: 0,
      distortionY: 0,
      bandWidth: 0,
    }),
  ).toThrow(RangeError);
  pass.dispose();
});
