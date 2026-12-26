import { OrthographicCamera } from "@fourjs/scene";
import { expect, it } from "vitest";
import {
  createPoissonDenoisePass,
  RenderTarget,
  Texture,
} from "../src/index.js";
it("binds a standalone signal, depth and normal guides and follows camera and target changes", () => {
  const camera = new OrthographicCamera(),
    source = new RenderTarget({ width: 16, height: 8, depthTexture: true }),
    target = new RenderTarget({ width: 16, height: 8 });
  const normals = new Texture({
    width: 1,
    height: 1,
    data: Uint8Array.of(128, 128, 255, 255),
  });
  const options = { source, camera, normals, target };
  const first = createPoissonDenoisePass(options);
  expect(first.source).toBe(source.colorTexture);
  if (first.effect.kind !== "graph") throw Error("Expected graph");
  expect(first.effect.sourceDepth).toBe(true);
  expect(Number.isInteger(first.effect.graph.coverage)).toBe(true);
  expect(first.effect.uniforms!.texel).toEqual([1 / 16, 1 / 8]);
  const before = first.effect.uniforms!.inverse;
  camera.zoom = 2;
  camera.updateProjectionMatrix();
  source.resize(4, 4);
  expect(first.effect.uniforms!.inverse).not.toEqual(before);
  expect(first.effect.uniforms!.texel).toEqual([0.25, 0.25]);
  source.reversedDepthBuffer = true;
  expect(first.effect.uniforms!.clear).toBe(0);
  const signal = new Texture({ width: 1, height: 1, data: new Uint8Array(4) });
  expect(
    createPoissonDenoisePass({ ...options, signal, noise: signal, samples: 1 })
      .effect,
  ).toMatchObject({ textures: { signal, noise: signal, normals } });
  const tile = new RenderTarget({ width: 4, height: 4 });
  const guided = createPoissonDenoisePass({
    ...options,
    noise: tile.colorTexture,
  });
  if (guided.effect.kind !== "graph") throw Error("Expected graph");
  tile.resize(2, 4);
  expect(guided.effect.uniforms!.noiseTexel).toEqual([0.5, 0.25]);
  tile.dispose();
  for (const invalid of [
    { source: target },
    { radius: -1 },
    { samples: 0 },
    { samples: 17 },
    { samples: 1.5 },
    { rings: 0 },
    { radiusExponent: 0 },
    { depthPhi: 0 },
    { lumaPhi: 0 },
    { normalPhi: 0 },
    { noiseChannel: 4 as 0 },
    { noiseChannel: 1.5 as 0 },
    { radius: NaN },
  ])
    expect(() =>
      createPoissonDenoisePass({ ...options, ...invalid }),
    ).toThrow();
  expect(() =>
    createPoissonDenoisePass({ ...options, normals: target.colorTexture }),
  ).toThrow();
  source.dispose();
  target.dispose();
  normals.dispose();
  signal.dispose();
});

it("keeps the attachment-bound default and accepts an explicit red-channel depth copy", () => {
  const camera = new OrthographicCamera(),
    source = new RenderTarget({ width: 16, height: 8, depthTexture: true }),
    target = new RenderTarget({ width: 16, height: 8 }),
    normals = new Texture({
      width: 1,
      height: 1,
      data: Uint8Array.of(128, 128, 255, 255),
    });
  const options = { source, camera, normals, target };

  // Without the option the effect binds the source's own depth attachment,
  // exactly the pre-#1409e-4 shape: `sourceDepth: true`, no texture entry.
  const plain = createPoissonDenoisePass(options);
  if (plain.effect.kind !== "graph") throw Error("Expected graph");
  expect(plain.effect.sourceDepth).toBe(true);
  expect(plain.effect.textures).not.toHaveProperty("sourceDepth");

  // With the option the copy replaces the attachment, and the attachment
  // binding disappears — the two forms are mutually exclusive.
  const depth = new Texture({ width: 16, height: 8 });
  const copied = createPoissonDenoisePass({ ...options, depthTexture: depth });
  if (copied.effect.kind !== "graph") throw Error("Expected graph");
  expect(copied.effect.sourceDepth).toBeUndefined();
  expect(copied.effect.textures).toMatchObject({ sourceDepth: depth });
  expect(copied.effect.uniforms!.radius).toBe(4);
  expect(copied.effect.uniforms!.phi).toEqual([5, 5, 5]);

  // A render-target texture may now carry the rotation tile too — but like
  // the signal, normal and depth guides, it must not alias the output target
  // the pass writes while sampling it.
  expect(() =>
    createPoissonDenoisePass({ ...options, noise: target.colorTexture }),
  ).toThrow();

  source.dispose();
  target.dispose();
  normals.dispose();
  depth.dispose();
});

it("accepts an explicit depth copy when the source has no depth attachment", () => {
  const camera = new OrthographicCamera(),
    source = new RenderTarget({ width: 16, height: 8 }),
    target = new RenderTarget({ width: 16, height: 8 }),
    normals = new Texture({
      width: 1,
      height: 1,
      data: Uint8Array.of(128, 128, 255, 255),
    });
  const depth = new Texture({ width: 16, height: 8 });
  const pass = createPoissonDenoisePass({
    source,
    camera,
    normals,
    target,
    depthTexture: depth,
  });
  if (pass.effect.kind !== "graph") throw Error("Expected graph");
  expect(pass.effect.sourceDepth).toBeUndefined();
  expect(pass.effect.textures).toMatchObject({ sourceDepth: depth });
  source.dispose();
  target.dispose();
  normals.dispose();
  depth.dispose();
});
