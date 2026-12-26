import { expect, it } from "vitest";
import { PerspectiveCamera } from "@fourjs/scene";
import {
  RenderTarget,
  Texture,
  createHemisphereAmbientOcclusionPass,
  validateEffectRenderPass,
} from "../src/index.js";

const kernel = [
  [0, 0, 1],
  [0.5, 0, 0.5],
  [-0.5, 0.5, 0],
] as const;

it("assembles the r187 SSAO visibility pass and follows the camera", () => {
  const camera = new PerspectiveCamera({ near: 0.1, far: 20 }),
    source = new RenderTarget({ width: 16, height: 8, depthTexture: true }),
    target = new RenderTarget({ width: 16, height: 8 });
  const options = { source, camera, target, kernel };
  const pass = createHemisphereAmbientOcclusionPass(options);
  validateEffectRenderPass(pass);
  expect(pass.source).toBe(source.colorTexture);
  expect(pass.target).toBe(target);
  if (pass.effect.kind !== "graph") throw Error("Expected a graph effect");
  expect(pass.effect.sourceDepth).toBe(true);
  expect(pass.effect.uniforms).toMatchObject({
    radius: 8,
    thresholds: [0.005, 0.05],
    nearFar: [0.1, 20],
    reversed: 0,
  });
  // The projection follows the camera and the attachment's depth convention.
  const flat = pass.effect.uniforms!.projection as readonly number[];
  camera.fieldOfView = Math.PI / 4;
  camera.updateProjectionMatrix();
  expect(pass.effect.uniforms!.projection).not.toEqual(flat);
  expect(pass.effect.uniforms!.reversed).toBe(0);
  source.reversedDepthBuffer = true;
  expect(pass.effect.uniforms!.projection).not.toEqual(flat);
  // The reversed flag is a uniform read at render time, so one graph serves
  // both conventions instead of freezing the one it was built under.
  expect(pass.effect.uniforms!.reversed).toBe(1);
  source.reversedDepthBuffer = false;

  // Both optional guides bind as named samplers over the same source.
  const normals = new Texture({
    width: 1,
    height: 1,
    data: Uint8Array.of(128, 128, 255, 255),
  });
  const noise = new Texture({
    width: 4,
    height: 4,
    data: Uint8Array.from({ length: 64 }, () => 200),
    filter: "nearest",
    wrap: "repeat",
  });
  const guided = createHemisphereAmbientOcclusionPass({
    ...options,
    normals,
    noise,
  });
  validateEffectRenderPass(guided);
  if (guided.effect.kind !== "graph") throw Error("Expected a graph effect");
  expect(guided.effect.textures).toMatchObject({ normals, noise });
  expect(guided.effect.uniforms!.noiseScale).toEqual([4, 2]);

  source.resize(32, 16);
  expect(guided.effect.uniforms!.noiseScale).toEqual([8, 4]);
  source.resize(16, 8);

  // Without a normal map the pass derives the normal from the reconstructed
  // position's derivatives; that graph is a different one, and it validates.
  const depthOnly = createHemisphereAmbientOcclusionPass({ ...options, noise });
  validateEffectRenderPass(depthOnly);
  if (depthOnly.effect.kind !== "graph") throw Error("Expected a graph effect");
  expect(depthOnly.effect.graph).not.toBe(guided.effect.graph);

  // An explicit red-channel depth input replaces the attachment.
  const depth = new Texture({ width: 16, height: 8 });
  const explicit = createHemisphereAmbientOcclusionPass({
    ...options,
    depthTexture: depth,
  });
  if (explicit.effect.kind !== "graph") throw Error("Expected a graph effect");
  expect(explicit.effect.sourceDepth).toBeUndefined();
  expect(explicit.effect.textures).toMatchObject({ sourceDepth: depth });
  validateEffectRenderPass(explicit);

  for (const invalid of [
    { source: target },
    { kernel: [] as const },
    { kernel: [[0, 0, Number.NaN]] as const },
    { kernel: [[0, 0] as unknown as [number, number, number]] },
    { kernelRadius: -1 },
    { minDistance: -0.1 },
    { maxDistance: 0.005 },
    { maxDistance: Number.POSITIVE_INFINITY },
  ])
    expect(() =>
      createHemisphereAmbientOcclusionPass({ ...options, ...invalid }),
    ).toThrow();
  expect(() =>
    createHemisphereAmbientOcclusionPass({
      ...options,
      normals: target.colorTexture,
    }),
  ).toThrow();
  expect(() =>
    createHemisphereAmbientOcclusionPass({
      ...options,
      noise: target.colorTexture,
    }),
  ).toThrow();
  // A target without a sampleable depth attachment or an explicit copy.
  const flatTarget = new RenderTarget({ width: 16, height: 8 });
  expect(() =>
    createHemisphereAmbientOcclusionPass({
      source: flatTarget,
      camera,
      kernel,
    }),
  ).toThrow();

  for (const resource of [source, target, normals, noise, depth, flatTarget])
    resource.dispose();
});
