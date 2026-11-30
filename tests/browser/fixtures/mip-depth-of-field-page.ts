import * as THREE from "three";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { DOFMipMapShader } from "three/addons/shaders/DOFMipMapShader.js";
import {
  Texture,
  RenderTarget,
  createMipDepthOfFieldEffect,
} from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
} from "@fourjs/scene";

async function probe(gpu: boolean) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const reference = new THREE.WebGLRenderer(),
    pass = new ShaderPass(DOFMipMapShader, "tDepth");
  const data = new Uint8Array(64 * 64 * 4);
  for (let y = 0; y < 64; y++)
    for (let x = 0; x < 64; x++)
      data.set(
        [255 * (x % 2), 255 * ((x >> 1) % 2), 255 * ((x >> 2) % 2), 37],
        4 * (y * 64 + x),
      );
  const color = new Texture({
    width: 64,
    height: 64,
    data,
    mipmaps: true,
    colorSpace: "linear",
    minFilter: "linear-mipmap-linear",
  });
  const refColor = new THREE.DataTexture(data, 64, 64);
  refColor.minFilter = THREE.LinearMipmapLinearFilter;
  refColor.magFilter = THREE.LinearFilter;
  refColor.generateMipmaps = true;
  refColor.needsUpdate = true;
  pass.uniforms.tColor.value = refColor;
  const source = new RenderTarget({
      width: 64,
      height: 64,
      depthTexture: true,
    }),
    target = new RenderTarget({ width: 64, height: 64 });
  const src = new THREE.WebGLRenderTarget(64, 64),
    dst = new THREE.WebGLRenderTarget(64, 64);
  const scene = new Scene(),
    view = createFullscreenViewport(new OrthographicCamera()),
    results = [];
  try {
    for (const [size, focus, blur, attached] of [
      [64, 0, 2, false],
      [64, 0.25, 1.3, false],
      [32, 0, 2, false],
      [64, 0.25, 2, true],
    ] as const) {
      source.resize(size, size);
      target.resize(size, size);
      src.setSize(size, size);
      dst.setSize(size, size);
      for (let i = 0; i < 4; i++) {
        const depth = (i * 64) / 255;
        native.render(
          scene,
          [{ ...view, x: i / 4, width: 1 / 4, clearColor: [depth, 0, 0, 0.6] }],
          undefined,
          source,
        );
        reference.setRenderTarget(src);
        reference.setScissorTest(true);
        reference.setScissor((i * size) / 4, 0, size / 4, size);
        reference.setClearColor(new THREE.Color(attached ? 1 : depth, 0, 0), 1);
        reference.clear();
        reference.setScissorTest(false);
      }
      native.renderEffect({
        kind: "effect",
        source: source.colorTexture,
        target,
        effect: createMipDepthOfFieldEffect(color, focus, blur, attached),
      });
      pass.uniforms.focus.value = focus;
      pass.uniforms.maxblur.value = blur;
      pass.render(reference, dst, src, 0, false);
      const actual = new Uint8Array(await native.readPixels(target)),
        oracle = new Uint8Array(actual.length);
      reference.readRenderTargetPixels(dst, 0, 0, size, size, oracle);
      let error = 0,
        minAlpha = 255;
      for (let i = 0; i < actual.length; i++) {
        error = Math.max(error, Math.abs(actual[i] - oracle[i]));
        if (i % 4 === 3) minAlpha = Math.min(minAlpha, actual[i]);
      }
      const samples = Array.from({ length: 4 }, (_, band) =>
        Array.from(
          actual.slice(
            4 * ((band * size) / 4 + 1),
            4 * ((band * size) / 4 + 1) + 3,
          ),
        ),
      );
      results.push({ error, minAlpha, samples });
    }
    return results;
  } finally {
    src.dispose();
    dst.dispose();
    refColor.dispose();
    pass.dispose();
    reference.dispose();
    source.dispose();
    target.dispose();
    color.dispose();
    native.dispose();
  }
}
declare global {
  interface Window {
    mipDofProbe: typeof probe;
  }
}
window.mipDofProbe = probe;
document.body.dataset.mipDof = "ready";
