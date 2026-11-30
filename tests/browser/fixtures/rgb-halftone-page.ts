import * as THREE from "three";
import { HalftonePass } from "three/examples/jsm/postprocessing/HalftonePass.js";
import {
  createRgbHalftonePasses,
  RenderTarget,
  type HalftoneShape,
  type HalftoneBlendMode,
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
async function probe(gpu: boolean) {
  registerEffectPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const reference = new THREE.WebGLRenderer({ premultipliedAlpha: false }),
    w = 24,
    h = 16;
  reference.setSize(w, h, false);
  native.resize(w, h);
  const rs = new THREE.WebGLRenderTarget(w, h),
    rt = rs.clone(),
    oracle = new HalftonePass({});
  oracle.setSize(w, h);
  const target = (half = false) =>
    new RenderTarget({
      width: w,
      height: h,
      depth: false,
      format: half ? "rgba16float" : "rgba8",
    });
  const source = target(),
    a = target(true),
    b = target(true),
    out = target();
  const view = createFullscreenViewport(new OrthographicCamera()),
    scene = new Scene();
  const result = [];
  try {
    async function run(
      name: string,
      shape: HalftoneShape,
      blendMode: HalftoneBlendMode,
      scatter: number,
      disabled: boolean,
      greyscale: boolean,
      spatial: boolean,
    ) {
      const colors: [number, number, number, number][] = [
        [0.31, 0.55, 0.69, 0.35],
        spatial ? [0.81, 0.48, 0.24, 0.6] : [0.31, 0.55, 0.69, 0.35],
      ];
      native.render(
        scene,
        colors.map((clearColor, i) => ({
          ...view,
          id: "v" + i,
          x: i * 0.5,
          width: 0.5,
          clearColor,
        })),
        undefined,
        source,
      );
      reference.setRenderTarget(rs);
      reference.setScissorTest(true);
      for (const [i, c] of colors.entries()) {
        reference.setScissor((i * w) / 2, 0, w / 2, h);
        reference.setClearColor(new THREE.Color(c[0], c[1], c[2]), c[3]);
        reference.clear();
      }
      reference.setScissorTest(false);
      const rotations = [0.23, 0.61, 0.94] as const,
        radius = 3.7,
        blending = 0.65;
      const passes = createRgbHalftonePasses({
        source,
        scratch: [a, b],
        target: out,
        rotations,
        radius,
        blending,
        shape,
        blendMode,
        scatter,
        disabled,
        greyscale,
      });
      for (const p of passes) native.renderEffect(p);
      const u = oracle.uniforms;
      u.shape.value =
        ["dot", "ellipse", "line", "square", "diamond"].indexOf(shape) + 1;
      u.blendingMode.value =
        ["linear", "multiply", "add", "lighter", "darker"].indexOf(blendMode) +
        1;
      [u.rotateR.value, u.rotateG.value, u.rotateB.value] = rotations;
      u.radius.value = radius;
      u.blending.value = blending;
      u.scatter.value = scatter;
      u.disable.value = disabled;
      u.greyscale.value = greyscale;
      oracle.render(reference, rt, rs, 0, false);
      const actual = new Uint8Array(await native.readPixels(out)),
        expected = new Uint8Array(actual.length);
      reference.readRenderTargetPixels(rt, 0, 0, w, h, expected);
      let max = 0,
        sum = 0,
        alpha = 0,
        grey = 0;
      const levels = new Set<number>();
      for (let i = 0; i < actual.length; i++) {
        const d = Math.abs(actual[i] - expected[i]);
        max = Math.max(max, d);
        sum += d;
        if (i % 4 === 3) alpha = Math.max(alpha, d);
        if (i % 4 === 0) {
          levels.add(actual[i]);
          grey = Math.max(
            grey,
            Math.abs(actual[i] - actual[i + 1]),
            Math.abs(actual[i] - actual[i + 2]),
          );
        }
      }
      return {
        name,
        max,
        mean: sum / actual.length,
        alpha,
        levels: levels.size,
        grey,
      };
    }
    for (const [shape, mode] of [
      ["dot", "linear"],
      ["ellipse", "multiply"],
      ["line", "add"],
      ["square", "lighter"],
      ["diamond", "darker"],
    ] as const)
      result.push(await run(shape, shape, mode, 0, false, false, false));
    result.push(
      await run("spatial", "dot", "linear", 0, false, false, true),
      await run("scatter", "ellipse", "multiply", 0.3, false, false, true),
      await run("grey", "dot", "linear", 0, false, true, true),
      await run("copy", "square", "linear", 0, true, false, true),
    );
    return result;
  } finally {
    for (const t of [source, a, b, out]) t.dispose();
    rs.dispose();
    rt.dispose();
    oracle.dispose();
    native.dispose();
    reference.dispose();
  }
}
declare global {
  interface Window {
    rgbHalftoneProbe: typeof probe;
  }
}
window.rgbHalftoneProbe = probe;
document.body.dataset.halftone = "ready";
