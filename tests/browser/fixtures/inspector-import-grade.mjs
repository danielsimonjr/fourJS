import { ColorGradingInspector } from "fourJS/diagnostics";
import { RenderTarget } from "@fourjs/render";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
} from "@fourjs/scene";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
  registerEffectPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import { ImportedCubeModule } from "three/addons/inspector/extensions/color-grading/modules/ImportedCubeModule.js";
import { parseCubeFormat } from "three/addons/inspector/extensions/color-grading/LUTMath.js";
import { lut3D } from "three/addons/tsl/display/Lut3DNode.js";
import * as T from "three/webgpu";
import { uniform, texture3D } from "three/tsl";

const editor = new ColorGradingInspector(document.body, [], 2);
window.runCubeImport = async (gpu) => {
  const stage = editor.stages[0],
    weight = stage.params.weight;
  const parsed = parseCubeFormat(stage.cube);
  const reference = new ImportedCubeModule("probe", { ...parsed, weight });
  const table = editor.exportLut().rgb;
  const source = new Float32Array(8 * 4);
  let cornerError = 0;
  for (let i = 0; i < 8; i++) {
    const expected = reference.applyPixel(i % 2, (i >> 1) % 2, i >> 2);
    for (let c = 0; c < 3; c++)
      cornerError = Math.max(
        cornerError,
        Math.abs(expected[c] - table[3 * i + c]),
      );
    source.set(parsed.data[i], 4 * i);
    source[4 * i + 3] = 1;
  }
  registerEffectPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const tex = new RenderTarget({ width: 1, height: 1, depth: false }),
    out = new RenderTarget({ width: 1, height: 1, depth: false });
  const scene = new Scene(),
    view = createFullscreenViewport(new OrthographicCamera());
  const three = new T.WebGPURenderer({
    forceWebGL: !gpu,
    canvas: document.createElement("canvas"),
  });
  await three.init();
  three.outputColorSpace = T.LinearSRGBColorSpace;
  const lut = new T.Data3DTexture(source, 2, 2, 2);
  lut.type = T.FloatType;
  lut.format = T.RGBAFormat;
  lut.minFilter = lut.magFilter = T.LinearFilter;
  lut.needsUpdate = true;
  const input = uniform(new T.Vector4());
  const material = new T.MeshBasicNodeMaterial();
  material.fragmentNode = lut3D(input, texture3D(lut), 2, weight);
  const quad = new T.QuadMesh(material),
    target = new T.RenderTarget(1, 1);
  let pixelError = 0;
  try {
    for (const v of [
      [13, 37, 199, 200],
      [157, 42, 203, 173],
      [247, 170, 25, 29],
      [111, 177, 233, 105],
      [0, 51, 255, 46],
      [128, 128, 128, 255],
    ]) {
      const normalized = v.map((c) => c / 255);
      native.render(
        scene,
        [{ ...view, clearColor: normalized }],
        undefined,
        tex,
      );
      native.renderEffect({
        kind: "effect",
        source: tex.colorTexture,
        target: out,
        effect: editor.effect,
      });
      const pixel = new Uint8Array(await native.readPixels(out));
      input.value.set(...normalized);
      three.setRenderTarget(target);
      quad.render(three);
      const expected = await three.readRenderTargetPixelsAsync(
        target,
        0,
        0,
        1,
        1,
      );
      for (let c = 0; c < 4; c++)
        pixelError = Math.max(pixelError, Math.abs(pixel[c] - expected[c]));
    }
    return { weight, cornerError, pixelError };
  } finally {
    target.dispose();
    lut.dispose();
    material.dispose();
    three.dispose();
    tex.dispose();
    out.dispose();
    native.dispose();
    editor.dispose();
  }
};
document.body.dataset.cubeImport = "ready";
