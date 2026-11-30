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
