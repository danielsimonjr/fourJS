import { expect, it, vi } from "vitest";
import * as THREE from "three";
import { GlitchPass as ThreeGlitch } from "three/addons/postprocessing/GlitchPass.js";
import {
  GlitchPass,
  RenderTarget,
  validateEffectRenderPass,
  type EffectRenderPass,
} from "../src/index.js";

it("matches r187 random draws and strong, trailing, bypass and wild frame schedules", () => {
  const generator = () => {
    let state = 123;
    return () =>
      (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  };
  let nativeRandom = () => 0.5;
  const native = new GlitchPass(2, () => nativeRandom()),
    target = new RenderTarget({ width: 4, height: 4 });
  const spy = vi.spyOn(Math, "random").mockReturnValue(0.5);
  const oracle = new ThreeGlitch(2),
    rt = new THREE.WebGLRenderTarget(4, 4);
  const renderer = {
    setRenderTarget() {},
    render() {},
  } as unknown as THREE.WebGLRenderer;
  nativeRandom = generator();
  spy.mockImplementation(generator());
  try {
    for (let frame = 0; frame < 340; frame++) {
      native.goWild = oracle.goWild = frame >= 330;
      oracle.render(renderer, rt, rt, 0, false);
      const uniforms = oracle.uniforms as Record<string, { value: number }>;
      native.render(
        {
          renderEffect(pass: EffectRenderPass) {
            validateEffectRenderPass(pass);
            if (uniforms.byp.value) {
              expect(pass.effect.kind).toBe("copy");
              return;
            }
            expect(pass.effect.kind).toBe("graph");
            if (pass.effect.kind === "graph") {
              const values = pass.effect.uniforms!;
              expect(values.amount).toBe(uniforms.amount.value);
              expect(values.seed).toBe(uniforms.seed.value);
              expect(values.angle).toBeCloseTo(uniforms.angle.value, 13);
              expect(values.jitter).toMatchObject([
                expect.closeTo(uniforms.seed_x.value, 13),
                expect.closeTo(uniforms.seed_y.value, 13),
              ]);
              expect(values.bands).toEqual([
                uniforms.distortion_x.value,
                uniforms.distortion_y.value,
              ]);
            }
          },
        },
        target,
      );
    }
  } finally {
    spy.mockRestore();
    native.dispose();
    oracle.dispose();
    target.dispose();
    rt.dispose();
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
