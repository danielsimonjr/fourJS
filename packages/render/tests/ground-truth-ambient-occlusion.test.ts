import { Box3, Vector3 } from "@fourjs/math";
import { OrthographicCamera, PerspectiveCamera } from "@fourjs/scene";
import { expect, it } from "vitest";
import {
  createGroundTruthAmbientOcclusionPasses,
  RenderTarget,
  Texture,
  validateEffectRenderPass,
  type GraphEffect,
  type GroundTruthAmbientOcclusionOptions,
} from "../src/index.js";

const target = () =>
  new RenderTarget({ width: 24, height: 16, depthTexture: true });
function setup(): GroundTruthAmbientOcclusionOptions {
  return {
    source: target(),
    camera: new PerspectiveCamera(),
    scratch: [target(), target()],
    target: target(),
  };
}
it("validates every display mode and caches horizon kernels across cameras", () => {
  const options = setup();
  for (const output of [
    "raw",
    "denoised",
    "composite",
    "depth",
    "normal",
    "diffuse",
  ] as const) {
    const passes = createGroundTruthAmbientOcclusionPasses({
      ...options,
      output,
    });
    expect(passes.length).toBe(
      ["diffuse", "normal", "depth"].includes(output) ? 1 : 4,
    );
    for (const p of passes) validateEffectRenderPass(p);
  }
  const f = (options: GroundTruthAmbientOcclusionOptions) =>
    createGroundTruthAmbientOcclusionPasses(options)[0].effect as GraphEffect;
  expect(f(options).graph).toBe(f(setup()).graph);
  options.source.reversedDepthBuffer = true;
  expect(f(options).uniforms?.clear).toBe(0);
  expect(f(options).uniforms?.orthographic).toBe(0);
});
it("resolves live clip bounds and camera transforms with optional noise, normals and Poisson controls", () => {
  const options = setup(),
    camera = new OrthographicCamera(),
    clipBox = new Box3(new Vector3(-2, -2, -2), new Vector3(2, 2, 2));
  const normals = target().colorTexture,
    noise = new Texture({
      width: 1,
      height: 1,
      data: Uint8Array.of(8, 0, 0, 255),
    });
  const passes = createGroundTruthAmbientOcclusionPasses({
    ...options,
    camera,
    clipBox,
    normals,
    denoiseNoise: noise,
    samples: 32,
    screenSpaceRadius: true,
    denoiseRings: 3,
    denoiseRadiusExponent: 1.5,
    denoiseSamples: 8,
  });
  expect(passes).toHaveLength(6);
  for (const p of passes) validateEffectRenderPass(p);
  noise.source = { width: 2, height: 4, data: new Uint8Array(32) };
  const finish = passes[passes.length - 1].effect as GraphEffect;
  expect(finish.uniforms!.noiseTexel).toEqual([0.5, 0.25]);
  const u = (passes[0].effect as GraphEffect).uniforms!;
  expect(u.orthographic).toBe(1);
  camera.position.set(3, 0, 0);
  clipBox.max.x = 4;
  expect(u.boxMax).toEqual([4, 2, 2]);
  expect((u.viewToWorld as number[])[12]).toBe(3);
  for (const p of createGroundTruthAmbientOcclusionPasses({
    ...options,
    samples: 29,
    output: "composite",
    denoiseRadius: 0,
  }))
    validateEffectRenderPass(p);
  for (const p of createGroundTruthAmbientOcclusionPasses({
    ...options,
    clipBox,
    normals,
    samples: 29,
    denoiseSamples: 16,
  }))
    validateEffectRenderPass(p);
  for (const p of createGroundTruthAmbientOcclusionPasses({
    ...options,
    output: "normal",
    normals,
  }))
    validateEffectRenderPass(p);
  noise.dispose();
});
it("rejects feedback, invalid scratch dimensions, empty sampling ranges and invalid denoise controls", () => {
  const o = setup();
  const cases: Partial<GroundTruthAmbientOcclusionOptions>[] = [
    { source: new RenderTarget({ width: 24, height: 16 }) },
    { target: o.source },
    { scratch: [o.scratch[0], o.scratch[0]] },
    { scratch: [o.scratch[0], new RenderTarget({ width: 32, height: 16 })] },
    { normals: o.scratch[0].colorTexture },
    { normals: o.target!.colorTexture },
    { radius: NaN },
    { radius: 0 },
    { thickness: 0 },
    { distanceExponent: 0 },
    { distanceFalloff: -1 },
    { distanceFalloff: 1.1 },
    { scale: 0 },
    { intensity: -1 },
    { intensity: 2 },
    { samples: 1.5 },
    { samples: 0 },
    { samples: 33 },
    { denoiseSamples: 0.5 },
    { denoiseSamples: 0 },
    { denoiseSamples: 17 },
    { denoiseRings: 0 },
    { denoiseRadiusExponent: 0 },
    { denoiseRadius: -1 },
    { lumaPhi: 0 },
    { depthPhi: 0 },
    { normalPhi: -1 },
  ];
  for (const opts of cases)
    expect(() =>
      createGroundTruthAmbientOcclusionPasses({ ...o, ...opts }),
    ).toThrow(RangeError);
});
it("samples an explicit red-channel depth texture instead of the attachment", () => {
  const options = setup(),
    copy = new RenderTarget({
      width: 24,
      height: 16,
      format: "rgba16float",
      depth: false,
    });
  try {
    const passes = createGroundTruthAmbientOcclusionPasses({
      ...options,
      depthTexture: copy.colorTexture,
      denoiseRadius: 0,
      output: "raw",
    });
    expect(passes.length).toBeGreaterThan(0);
    for (const p of passes) {
      validateEffectRenderPass(p);
      if (p.effect.kind !== "graph") throw new Error();
      expect(p.effect.sourceDepth).toBeUndefined();
      expect(p.effect.textures?.sourceDepth).toBe(copy.colorTexture);
    }
    const source = new RenderTarget({ width: 24, height: 16 });
    const withoutAttachment = createGroundTruthAmbientOcclusionPasses({
      source,
      camera: options.camera,
      scratch: options.scratch,
      target: options.target,
      depthTexture: copy.colorTexture,
      denoiseRadius: 0,
      output: "raw",
    });
    for (const p of withoutAttachment) validateEffectRenderPass(p);
    source.dispose();
    for (const depthTexture of [
      new Texture({ width: 1, height: 1, dimension: "cube" }),
      new Texture({ width: 1, height: 1, dimension: "3d", depth: 1 }),
    ]) {
      const rejected = createGroundTruthAmbientOcclusionPasses({
        ...options,
        depthTexture,
        denoiseRadius: 0,
        output: "raw",
      });
      expect(() => validateEffectRenderPass(rejected[0])).toThrow(RangeError);
    }
  } finally {
    copy.dispose();
    options.source.dispose();
    options.scratch[0].dispose();
    options.scratch[1].dispose();
    options.target?.dispose();
  }
});
