import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import {
  Mesh,
  RenderTarget,
  setShaderDrawHooks,
  shaderToneMapRgb,
  shaderToneMapping,
  shaderToneMappingExposure,
  updateShaderToneMappingExposure,
} from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import * as T from "three/webgpu";
import {
  linearToneMapping,
  reinhardToneMapping,
  cineonToneMapping,
  acesFilmicToneMapping,
  agxToneMapping,
  neutralToneMapping,
  toneMapping,
  ToneMappingNode,
  toneMappingExposure,
  uniform,
  vec4,
} from "three/tsl";

const modes = [
  ["none", T.NoToneMapping],
  ["linear", T.LinearToneMapping, linearToneMapping],
  ["reinhard", T.ReinhardToneMapping, reinhardToneMapping],
  ["cineon", T.CineonToneMapping, cineonToneMapping],
  ["aces-filmic", T.ACESFilmicToneMapping, acesFilmicToneMapping],
  ["agx", T.AgXToneMapping, agxToneMapping],
  ["neutral", T.NeutralToneMapping, neutralToneMapping],
];
const swatches = [
  [[0, 0, 0, 1], 1],
  [[0.003, 0.04, 0.085, 0.75], 1],
  [[0.075, 0.4, 0.8, 0.5], 1],
  [[4, 0.6, 0.08, 0.25], 0.5],
  [[0.18, 1.5, 12, 0.125], 2],
  [[4, 1, 2, 0.375], 0],
  [[-0.05, 0.1, 1.5, 0.625], 1.25],
];
// Independently evaluated double-precision anchors for the exposed HDR triplet [2, 0.3, 0.04].
const anchors = {
  linear: [1, 0.3, 0.04],
  reinhard: [0.6666666667, 0.2307692308, 0.0384615385],
  cineon: [0.8181262845, 0.3552477997, 0.0294575225],
  "aces-filmic": [1, 0.469549476, 0.1101869123],
  agx: [0.849506356, 0.3769316804, 0.2068234145],
  neutral: [0.9602758621, 0.2406108784, 0.1305444691],
};

window.toneMappingProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const ref = new T.WebGPURenderer({
    forceWebGL: !gpu,
    canvas: document.createElement("canvas"),
  });
  const target = new RenderTarget({
      width: 1,
      height: 1,
      format: "rgba16float",
    }),
    rt = new T.RenderTarget(1, 1, { type: T.HalfFloatType });
  const geo = planeGeometry({ width: 2, height: 2 }),
    rg = new T.PlaneGeometry(2, 2);
  const scene = new Scene(),
    rs = new T.Scene();
  const camera = new OrthographicCamera({ near: 0.1, far: 10 }),
    rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = rc.position.z = 2;
  const view = createFullscreenViewport(camera),
    rows = [];
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    await ref.init();
    ref.setSize(1, 1);
    ref.setRenderTarget(rt);
    for (const [mode, id, fn] of modes) {
      const paths = ["factory", "constructor"];
      if (fn) paths.push("function");
      if (mode === "none") paths.push("exposure");
      for (const path of paths) {
        const b = new NodeMaterialBuilder(),
          rgba = b.uniform("rgba", "vec4"),
          color = uniform(new T.Vector4()),
          gain = uniform(1);
        const rm = new T.MeshBasicNodeMaterial();
        if (path === "function") {
          b.output.color = b.vec4(
            shaderToneMapRgb(
              b,
              rgba.swizzle("xyz"),
              mode,
              b.uniform("gain", "float"),
            ),
            rgba.swizzle("w"),
          );
          rm.fragmentNode = vec4(fn(color.rgb, gain), color.a);
        } else if (path === "exposure") {
          const e = shaderToneMappingExposure(b);
          b.output.color = b.vec4(e, e, e, rgba.swizzle("w"));
          rm.fragmentNode = vec4(
            toneMappingExposure,
            toneMappingExposure,
            toneMappingExposure,
            color.a,
          );
        } else {
          const explicit = path === "factory";
          b.output.color = shaderToneMapping(
            b,
            rgba,
            mode,
            explicit && mode !== "none"
              ? b.uniform("gain", "float")
              : undefined,
          );
          const mapped = explicit
            ? toneMapping(id, gain, color)
            : new ToneMappingNode(
                T.NoToneMapping,
                undefined,
                color,
              ).setToneMapping(id);
          rm.fragmentNode = mapped;
        }
        const mat = b.build(),
          mesh = new Mesh(geo, mat),
          other = new T.Mesh(rg, rm);
        const drawExposure =
          path === "exposure" || (path === "constructor" && mode !== "none");
        if (drawExposure)
          setShaderDrawHooks(mat, { frame: updateShaderToneMappingExposure });
        scene.add(mesh);
        rs.add(other);
        resolveWorldTransforms(scene);
        try {
          for (const [index, [input, exposure]] of swatches.entries()) {
            native.toneMappingExposure = drawExposure
              ? index === 0
                ? undefined
                : exposure
              : 3.25;
            ref.toneMappingExposure = drawExposure ? exposure : 3.25;
            if (path === "function" || (path === "factory" && mode !== "none"))
              mat.setUniform("gain", exposure);
            mat.setUniform("rgba", input);
            gain.value = exposure;
            color.value.fromArray(input);
            native.render(scene, [view], undefined, target);
            ref.render(rs, rc);
            const actual = Array.from(
              new Float32Array(await native.readPixels(target)),
            ).slice(0, 4);
            const raw = await ref.readRenderTargetPixelsAsync(rt, 0, 0, 1, 1);
            const reference = Array.from(raw.slice(0, 4), (v) =>
              T.DataUtils.fromHalfFloat(v),
            );
            let expected;
            if (path === "exposure")
              expected = [exposure, exposure, exposure, input[3]];
            else if (mode === "none") expected = input;
            else if (index === 3) expected = [...anchors[mode], input[3]];
            else if (mode === "linear")
              expected = [
                ...input
                  .slice(0, 3)
                  .map((x) => Math.min(1, Math.max(0, x * exposure))),
                input[3],
              ];
            else if (mode === "reinhard")
              expected = [
                ...input.slice(0, 3).map((x) => {
                  const v = x * exposure;
                  return Math.min(1, Math.max(0, v / (1 + v)));
                }),
                input[3],
              ];
            rows.push({
              mode,
              path,
              index,
              alpha: input[3],
              actual,
              reference,
              expected,
            });
          }
        } finally {
          scene.remove(mesh);
          rs.remove(other);
          setShaderDrawHooks(mat, null);
          mat.dispose();
          rm.dispose();
        }
      }
    }
    return rows;
  } finally {
    geo.dispose();
    rg.dispose();
    target.dispose();
    rt.dispose();
    native.dispose();
    ref.dispose();
  }
};
document.body.dataset.toneMapping = "ready";
