import { afterEach, expect, it } from "vitest";
import {
  liveRenderTargetCount,
  validateEffectRenderPass,
} from "@fourjs/render";
import {
  Color,
  DataTexture,
  DepthTexture,
  FloatType,
  NoToneMapping,
  PerspectiveCamera,
  RGBAFormat,
  Scene,
  SRGBColorSpace,
  WebGLRenderTarget,
} from "../src/compat/three.js";
import { HalftonePass } from "../src/compat/addons/postprocessing/HalftonePass.js";
import { LUTPass } from "../src/compat/addons/postprocessing/LUTPass.js";
import { RenderPixelatedPass } from "../src/compat/addons/postprocessing/RenderPixelatedPass.js";
import { SAOPass } from "../src/compat/addons/postprocessing/SAOPass.js";
import { SSAARenderPass } from "../src/compat/addons/postprocessing/SSAARenderPass.js";
import { SSAOPass } from "../src/compat/addons/postprocessing/SSAOPass.js";
import { SSRPass } from "../src/compat/addons/postprocessing/SSRPass.js";
import { TAARenderPass } from "../src/compat/addons/postprocessing/TAARenderPass.js";

const disposables = [];

function own(resource) {
  disposables.push(resource);
  return resource;
}

afterEach(() => {
  while (disposables.length) disposables.pop().dispose();
});

function fixture({ depth = false, float = true } = {}) {
  const draws = [];
  const captures = [];
  const renderer = {
    native: {
      disposed: false,
      initialized: true,
      capabilities: {
        backend: "webgl",
        floatRenderTargets: float,
        maxTextureSize: 8192,
      },
      render(scene, viewports, extra, target) {
        captures.push({ scene, viewports, extra, target });
      },
      renderEffect(pass) {
        validateEffectRenderPass(pass);
        draws.push(pass);
      },
    },
    outputColorSpace: SRGBColorSpace,
    toneMapping: NoToneMapping,
    toneMappingExposure: 1,
    getClearColor: (result) => result.copy(new Color(0)),
    getClearAlpha: () => 1,
  };
  const scene = own(new Scene());
  const camera = own(new PerspectiveCamera(50, 1.5, 0.1, 100));
  camera.position.z = 5;
  camera.updateMatrixWorld();
  const read = own(
    new WebGLRenderTarget(12, 8, {
      depthBuffer: depth,
      depthTexture: depth ? new DepthTexture(12, 8) : null,
    }),
  );
  const write = own(new WebGLRenderTarget(12, 8));
  return { renderer, scene, camera, read, write, draws, captures };
}

it("uses default halftone modes for unknown values and preserves channel settings", () => {
  const { renderer, read, write, draws } = fixture();
  const pass = own(new HalftonePass());
  pass.setSize(12, 8);
  expect([pass.uniforms.width.value, pass.uniforms.height.value]).toEqual([
    12, 8,
  ]);
  pass.render(renderer, write, read);
  const graph = draws[2].effect.graph;

  pass.uniforms.shape.value = 99;
  pass.uniforms.blendingMode.value = 99;
  pass.uniforms.rotateB.value = 0.125;
  pass.uniforms.scatter.value = 0.25;
  pass.uniforms.blending.value = 0.5;
  pass.renderToScreen = true;
  pass.render(renderer, write, read);

  const output = draws[5];
  expect(output.target).toBeNull();
  expect(output.effect.graph).toBe(graph);
  expect(output.effect.uniforms.screen).toEqual([4, 0.125, 0.25]);
  expect(output.effect.uniforms.blending).toBe(0.5);
  expect(pass.uniforms.tDiffuse.value).toBe(read.texture);
  pass.dispose();
  expect(pass.uniforms.tDiffuse.value).toBeNull();
});

it("reorders a vertical byte strip and a horizontal float strip to the same LUT atlas", () => {
  const { renderer, read, write, draws } = fixture();
  const pass = own(new LUTPass({ intensity: 0.25 }));
  const vertical = Uint8ClampedArray.from(
    Array.from({ length: 8 }, (_, i) => [i, i + 8, i + 16, 255]).flat(),
  );
  const byteTexture = own(new DataTexture(vertical, 2, 4));
  pass.lut = byteTexture;
  expect(pass.lut).toBe(byteTexture);
  expect(pass.intensity).toBe(0.25);
  pass.render(renderer, write, read);
  const byteLut = draws[0].effect.textures.lut;
  expect(byteLut.source.data).toEqual(
    Uint8Array.from(
      [0, 1, 4, 5, 2, 3, 6, 7].flatMap((i) => [i, i + 8, i + 16, 255]),
    ),
  );

  const horizontal = Float32Array.from(
    [0, 1, 4, 5, 2, 3, 6, 7].flatMap((i) => [i / 8, 0.5, 1, 1]),
  );
  pass.lut = own(new DataTexture(horizontal, 4, 2, RGBAFormat, FloatType));
  expect(byteLut.disposed).toBe(true);
  pass.render(renderer, write, read);
  const effect = draws[1].effect;
  const floatLut = effect.textures.lut;
  const data = floatLut.source.data;
  expect(floatLut.format).toBe("rgba16float");
  expect(
    Array.from(
      new Uint16Array(data.buffer, data.byteOffset, data.byteLength / 2),
    ),
  ).toEqual(
    [0, 0x3000, 0x3800, 0x3900, 0x3400, 0x3600, 0x3a00, 0x3b00].flatMap(
      (red) => [red, 0x3800, 0x3c00, 0x3c00],
    ),
  );
  expect(effect.uniforms.strength).toBe(0.25);

  pass.intensity = 0;
  pass.render(renderer, write, read);
  expect(draws[2].effect.kind).toBe("copy");
  expect(draws[2].source).toBe(read.native.colorTexture);
});

it("updates pixel size and edge strengths before drawing into the read target", () => {
  const { renderer, scene, camera, read, write, draws, captures } = fixture();
  const pass = own(new RenderPixelatedPass(2, scene, camera));
  pass.pixelSize = 4;
  pass.depthEdgeStrength = 0.25;
  pass.normalEdgeStrength = 0.75;
  pass.render(renderer, write, read);
  expect([
    pass.pixelSize,
    pass.depthEdgeStrength,
    pass.normalEdgeStrength,
  ]).toEqual([4, 0.25, 0.75]);
  expect([captures[0].target.width, captures[0].target.height]).toEqual([3, 2]);
  expect(draws.at(-1).target).toBe(read.native);
});

it.each([SSAARenderPass, TAARenderPass])(
  "%p presents its scene result to the screen and releases intermediate targets",
  (PassClass) => {
    const { renderer, scene, camera, read, write, draws, captures } = fixture({
      float: false,
    });
    const before = liveRenderTargetCount();
    const pass = own(new PassClass(scene, camera, 0, 1));
    pass.sampleLevel = 1;
    pass.unbiased = false;
    pass.renderToScreen = true;
    if (pass instanceof TAARenderPass) pass.accumulate = true;
    pass.render(renderer, write, read);

    expect(captures[0].scene).toBe(scene.native);
    expect(captures[0].target).not.toBe(read.native);
    expect(draws.at(-1).target).toBeNull();
    expect(draws.at(-1).source.renderTarget.width).toBe(12);
    expect(draws.at(-1).source.renderTarget.height).toBe(8);
    if (pass instanceof TAARenderPass) expect(pass.accumulateIndex).toBe(2);
    pass.dispose();
    expect(liveRenderTargetCount()).toBe(before);
  },
);

it("renders SAO visibility without blur and SSR beauty as an unchanged copy", () => {
  const { renderer, scene, camera, read, write, draws, captures } = fixture({
    depth: true,
  });
  const sao = own(new SAOPass(scene, camera));
  sao.setSize(12, 8);
  sao.params.saoBlur = false;
  sao.params.output = SAOPass.OUTPUT.SAO;
  sao.renderToScreen = true;
  sao.render(renderer, write, read);
  expect([sao.resolution.x, sao.resolution.y]).toEqual([12, 8]);
  expect(draws).toHaveLength(1);
  expect(draws[0].target).toBeNull();
  expect(draws[0].effect.sourceDepth).toBe(true);

  const ssr = own(new SSRPass({ scene, camera }));
  ssr.setSize(12, 8);
  ssr.output = SSRPass.OUTPUT.Beauty;
  ssr.render(renderer, write, read);
  expect([ssr.width, ssr.height]).toEqual([12, 8]);
  expect(draws[1].effect.kind).toBe("copy");
  expect(draws[1].source).toBe(read.native.colorTexture);
  expect(draws[1].target).toBe(write.native);
  expect(captures).toHaveLength(0);
});

it("captures depth for SSAO when the read buffer has none", () => {
  const { renderer, scene, camera, read, write, draws, captures } = fixture();
  const before = liveRenderTargetCount();
  const ssao = own(new SSAOPass(scene, camera));
  ssao.setSize(12, 8);
  ssao.render(renderer, write, read);
  expect([ssao.width, ssao.height]).toEqual([12, 8]);
  expect(captures).toHaveLength(1);
  expect(captures[0].scene).toBe(scene.native);
  expect(draws[0].source).toBe(captures[0].target.colorTexture);
  expect(draws[0].target).toBe(write.native);
  ssao.dispose();
  expect(liveRenderTargetCount()).toBe(before);
});
