import {
  createBlendEffect,
  createTextureOverlayEffect,
  createCopyEffect,
  createDepthVisualizationEffect,
  RenderTarget,
  type ScreenEffect,
} from "@fourjs/render";
import {
  WebglRenderer,
  registerEffectPipeline,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
} from "@fourjs/scene";
import * as T from "three";
import { TexturePass } from "three/addons/postprocessing/TexturePass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { BlendShader } from "three/addons/shaders/BlendShader.js";
import { CopyShader } from "three/addons/shaders/CopyShader.js";
import { UnpackDepthRGBAShader } from "three/addons/shaders/UnpackDepthRGBAShader.js";

async function probe(gpu: boolean) {
  registerEffectPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const reference = new T.WebGLRenderer({ premultipliedAlpha: false });
  const width = 4,
    height = 2;
  const source = new RenderTarget({ width, height, depth: false }),
    second = new RenderTarget({ width, height, depth: false }),
    output = new RenderTarget({
      width,
      height,
      format: "rgba16float",
      depth: false,
    });
  const rs = new T.WebGLRenderTarget(width, height),
    other = rs.clone(),
    rt = new T.WebGLRenderTarget(width, height, { type: T.HalfFloatType });
  const scene = new Scene(),
    view = createFullscreenViewport(new OrthographicCamera());
  const colors: [number, number, number, number][] = [
    [0, 1, 1, 0],
    [0, 0, 1, 1],
    [64 / 255, 153 / 255, 26 / 255, 204 / 255],
    [1, 26 / 255, 179 / 255, 51 / 255],
  ];
  function fill(
    result: RenderTarget,
    three: T.WebGLRenderTarget,
    offset: number,
  ) {
    const views = colors.map((_, i) => ({
      ...view,
      id: String(i),
      x: i / width,
      width: 1 / width,
      clearColor: colors[(i + offset) % width],
    }));
    native.render(scene, views, undefined, result);
    reference.setRenderTarget(three);
    reference.setScissorTest(true);
    for (const [i, v] of views.entries()) {
      const [r, g, b, a] = v.clearColor;
      reference.setScissor(i, 0, 1, height);
      reference.setClearColor(new T.Color(r, g, b), a);
      reference.clear();
    }
    reference.setScissorTest(false);
  }
  const frames: { name: string; error: number; pixels: number[] }[] = [];
  async function compare(
    name: string,
    effect: ScreenEffect,
    pass: ShaderPass | TexturePass,
  ) {
    try {
      native.renderEffect({
        kind: "effect",
        source: source.colorTexture,
        target: output,
        effect,
      });
      if (pass instanceof TexturePass) {
        fill(source, rt, 0);
        pass.render(reference, rs, rt, 0, false);
      } else pass.render(reference, rt, rs, 0, false);
      const actual = new Float32Array(await native.readPixels(output)),
        oracle = new Uint16Array(width * height * 4);
      reference.readRenderTargetPixels(rt, 0, 0, width, height, oracle);
      frames.push({
        name,
        error: Math.max(
          ...actual.map((v, i) =>
            Math.abs(v - T.DataUtils.fromHalfFloat(oracle[i])),
          ),
        ),
        pixels: [...actual.slice(0, 8)],
      });
    } finally {
      pass.dispose();
    }
  }
  try {
    fill(source, rs, 0);
    fill(second, other, 2);
    for (const opacity of [0, 0.375, 1]) {
      const pass = new ShaderPass(CopyShader);
      pass.uniforms.opacity.value = opacity;
      await compare("copy", createCopyEffect(opacity), pass);
    }
    for (const [progress, opacity] of [
      [0, 0.7],
      [0.35, 0.4],
      [1, 0.7],
      [1.2, 1],
    ]) {
      const pass = new ShaderPass(BlendShader, "tDiffuse1");
      pass.uniforms.tDiffuse2.value = other.texture;
      pass.uniforms.mixRatio.value = progress;
      pass.uniforms.opacity.value = opacity;
      await compare(
        "blend",
        createBlendEffect(second.colorTexture, progress, opacity),
        pass,
      );
    }
    for (const opacity of [0, 0.375, 1, 1.25]) {
      await compare(
        "texture overlay",
        createTextureOverlayEffect(second.colorTexture, opacity),
        new TexturePass(other.texture, opacity),
      );
    }
    for (const encoding of ["red", "rgba"] as const)
      for (const reversedDepth of [false, true]) {
        const shader = {
          ...UnpackDepthRGBAShader,
          defines: reversedDepth ? { USE_REVERSED_DEPTH_BUFFER: 1 } : {},
          fragmentShader: UnpackDepthRGBAShader.fragmentShader,
        };
        if (encoding === "rgba")
          shader.fragmentShader =
            "#include <packing>\n" +
            shader.fragmentShader.replace(
              "texture2D( tDiffuse, vUv ).r",
              "unpackRGBAToDepth(texture2D(tDiffuse,vUv))",
            );
        const pass = new ShaderPass(shader);
        pass.uniforms.opacity.value = 0.625;
        await compare(
          encoding + (reversedDepth ? " reversed" : " forward"),
          createDepthVisualizationEffect({
            encoding,
            reversedDepth,
            opacity: 0.625,
          }),
          pass,
        );
      }
    return frames;
  } finally {
    for (const resource of [
      source,
      second,
      output,
      rs,
      other,
      rt,
      native,
      reference,
    ])
      resource.dispose();
  }
}
declare global {
  interface Window {
    compositeDepthProbe: typeof probe;
  }
}
window.compositeDepthProbe = probe;
document.body.dataset.compositeDepth = "ready";
