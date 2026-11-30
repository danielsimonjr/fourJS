import { expect, it } from "vitest";
import { PerspectiveCamera } from "@fourjs/scene";
import {
  RenderTarget,
  Texture,
  createScalableObscurancePasses,
  validateEffectRenderPass,
} from "../src/index.js";
it("assembles depth-guided passes and follows the camera, clipping convention and target size", () => {
  const camera = new PerspectiveCamera({ far: 20 }),
    source = new RenderTarget({ width: 16, height: 8, depthTexture: true }),
    a = new RenderTarget({ width: 16, height: 8 }),
    b = new RenderTarget({ width: 16, height: 8 }),
    target = new RenderTarget({ width: 16, height: 8 });
  const options = { source, camera, target, scratch: [a, b] as const },
    passes = createScalableObscurancePasses(options);
  for (const pass of [
    ...passes,
    ...createScalableObscurancePasses({ ...options, blurRadius: 12 }),
  ])
    validateEffectRenderPass(pass);
  expect(passes.map((p) => p.target)).toEqual([a, b, target]);
  const [raw, v, h] = passes.map((p) => {
    if (p.effect.kind !== "graph") throw Error();
    return p.effect;
  });
  expect(v.uniforms!.step).toEqual([0, 1 / 8]);
  expect(h.uniforms!.step).toEqual([1 / 16, 0]);
  expect(v.textures!.ao).toBe(a.colorTexture);
  expect(h.textures!.ao).toBe(b.colorTexture);
  const old = raw.uniforms!.inverse;
  camera.far = 40;
  camera.updateProjectionMatrix();
  source.reversedDepthBuffer = true;
  expect(raw.uniforms!.estimator).toEqual([1 / 40, 0, 0.5, 0.18]);
  expect(raw.uniforms!.inverse).not.toEqual(old);
  expect(v.uniforms!.clear).toBe(0);
  source.resize(32, 8);
  expect(h.uniforms!.step).toEqual([1 / 32, 0]);
  expect(raw.uniforms!.radiusStep).toEqual([100 / 224, 100 / 56]);
  source.resize(16, 8);
  const normals = new Texture({
    width: 1,
    height: 1,
    data: Uint8Array.of(128, 128, 255, 255),
  });
  for (const output of ["visibility", "composite"] as const) {
    const [p] = createScalableObscurancePasses({
      ...options,
      normals,
      blurRadius: 0,
      output,
    });
    validateEffectRenderPass(p);
    expect(p.target).toBe(target);
  }
  for (const invalid of [
    { source: a },
    { target: source },
    { blurRadius: 13 },
    { blurRadius: 0.5 },
    { scale: 0 },
    { intensity: -1 },
    { randomSeed: NaN },
    { kernelRadius: -1 },
    { minResolution: -1 },
    { blurStdDev: 0 },
    { blurDepthCutoff: -1 },
    { scratch: undefined },
    { scratch: [a, a] as const },
    { normals: target.colorTexture },
    { normals: a.colorTexture },
  ])
    expect(() =>
      createScalableObscurancePasses({ ...options, ...invalid }),
    ).toThrow();
  camera.far = Infinity;
  expect(() => createScalableObscurancePasses(options)).toThrow();
  for (const t of [source, a, b, target, normals]) t.dispose();
});
