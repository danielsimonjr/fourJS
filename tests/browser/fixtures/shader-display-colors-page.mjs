import { ColorManagement } from "@fourjs/math";
import {
  ShaderGraphBuilder,
  shaderConvertColorSpace,
  shaderLinearToSrgb,
  shaderLuminance,
  shaderWorkingLuminanceCoefficients,
  shaderPremultiplyAlpha,
  shaderSrgbToLinear,
  shaderUnpremultiplyAlpha,
} from "@fourjs/materials";
import { RenderTarget } from "@fourjs/render";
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
import * as T from "three/webgpu";
import {
  ColorSpaceNode,
  colorSpaceToWorking,
  convertColorSpace,
  luminance,
  workingLuminanceCoefficients,
  premultiplyAlpha,
  sRGBTransferEOTF,
  sRGBTransferOETF,
  uniform,
  unpremultiplyAlpha,
  vec4,
  workingToColorSpace,
} from "three/tsl";
import {
  DisplayP3ColorSpaceImpl,
  LinearDisplayP3ColorSpaceImpl,
  LinearRec2020ColorSpaceImpl,
} from "three/addons/math/ColorSpaces.js";

const inputs = [
  [0, 0.0031308, 0.04045, 0],
  [-0.12, 0.00313, 0.04044, 0.125],
  [0.003131, 0.04046, 0.5, 0.5],
  [1.3, -0.33, 1.8, 0.75],
  [0, 1, 0, 1],
  [0.61, 0.28, 0.03, 0.2],
];
const cases = [
  { op: "luminance", working: "linear" },
  { op: "luminance", working: "display-p3-linear" },
  { op: "luminance", working: "rec2020-linear" },
  { op: "sRGBTransferEOTF" },
  { op: "sRGBTransferOETF" },
  { op: "premultiplyAlpha" },
  { op: "unpremultiplyAlpha" },
  { op: "convertColorSpace", source: "srgb", target: "display-p3" },
  { op: "convertColorSpace", source: "display-p3", target: "srgb" },
  { op: "convertColorSpace", source: "srgb", target: "srgb" },
  { op: "convertColorSpace", source: "", target: "srgb" },
  {
    op: "convertColorSpace",
    source: "srgb",
    target: "display-p3",
    enabled: false,
  },
  { op: "workingToColorSpace", working: "display-p3-linear", target: "srgb" },
  { op: "colorSpaceToWorking", working: "display-p3-linear", source: "srgb" },
  { op: "ColorSpaceNode", source: "display-p3", target: "linear" },
  {
    op: "ColorSpaceNode",
    source: "WorkingColorSpace",
    working: "display-p3-linear",
    target: "OutputColorSpace",
  },
];
const referenceName = (name) =>
  name === "linear" ? T.LinearSRGBColorSpace : name;
const decode = (x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
const encode = (x) =>
  x <= 0.0031308 ? 12.92 * x : 1.055 * x ** 0.41666 - 0.055;
// Linear-light conversions from the D65 sRGB and Display P3 primary chromaticities.
const toP3 = [
  [0.82246197, 0.17753803, 0],
  [0.0331942, 0.9668058, 0],
  [0.01708263, 0.07239744, 0.91051993],
];
const toSrgb = [
  [1.22494018, -0.22494018, 0],
  [-0.04205695, 1.04205695, 0],
  [-0.01963755, -0.07863605, 1.0982736],
];
function expected(op, input, source, target, enabled) {
  const alpha = input[3];
  let rgb = input.slice(0, 3);
  if (op === "luminance") {
    const weights = {
      linear: [0.2126, 0.7152, 0.0722],
      "display-p3-linear": [0.2289, 0.6917, 0.0793],
      "rec2020-linear": [0.2627, 0.678, 0.0593],
    }[source];
    return [
      ...weights,
      weights.reduce((y, weight, i) => y + weight * rgb[i], 0),
    ];
  }
  if (op === "premultiplyAlpha") rgb = rgb.map((v) => v * alpha);
  else if (op === "unpremultiplyAlpha")
    rgb = rgb.map((v) => (alpha === 0 ? 0 : v / alpha));
  else if (op === "sRGBTransferEOTF") rgb = rgb.map(decode);
  else if (op === "sRGBTransferOETF") rgb = rgb.map(encode);
  else if (enabled && source && target && source !== target) {
    if (source === "srgb" || source === "display-p3") rgb = rgb.map(decode);
    const fromP3 = source.startsWith("display-p3"),
      intoP3 = target.startsWith("display-p3");
    if (fromP3 !== intoP3)
      rgb = (fromP3 ? toSrgb : toP3).map((row) =>
        row.reduce((sum, v, i) => sum + v * rgb[i], 0),
      );
    if (target === "srgb" || target === "display-p3") rgb = rgb.map(encode);
  }
  return [...rgb, alpha];
}

window.displayColorsProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer(),
    ref = new T.WebGPURenderer({ forceWebGL: !gpu });
  const inputTarget = new RenderTarget({ width: 1, height: 1 }),
    target = new RenderTarget({ width: 1, height: 1, format: "rgba16float" });
  const rt = new T.RenderTarget(1, 1, { type: T.HalfFloatType });
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 5);
  camera.position.z = 2;
  const geo = new T.PlaneGeometry(2, 2),
    mesh = new T.Mesh(geo);
  scene.add(mesh);
  const originalMaterial = mesh.material;
  const rc = T.ColorManagement,
    prior = rc.workingColorSpace,
    wasEnabled = rc.enabled,
    rows = [];
  rc.define({
    "display-p3": DisplayP3ColorSpaceImpl,
    "rec2020-linear": LinearRec2020ColorSpaceImpl,
    "display-p3-linear": LinearDisplayP3ColorSpaceImpl,
  });
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    await ref.init();
    native.render(
      new Scene(),
      [createFullscreenViewport(new OrthographicCamera())],
      undefined,
      inputTarget,
    );
    ref.outputColorSpace = T.SRGBColorSpace;
    ref.setRenderTarget(rt);
    for (const spec of cases) {
      const { op, working = "linear", enabled = true } = spec;
      const resolve = (id) =>
        id === "OutputColorSpace"
          ? "srgb"
          : id === "WorkingColorSpace" || id === undefined
            ? working
            : id;
      const source = resolve(spec.source),
        dest = resolve(spec.target),
        management = new ColorManagement(working);
      management.enabled = rc.enabled = enabled;
      rc.workingColorSpace = referenceName(working);
      const b = new ShaderGraphBuilder("screen"),
        rgba = b.uniform("rgba", "vec4"),
        color = uniform(new T.Vector4()),
        mat = new T.MeshBasicNodeMaterial();
      mesh.material = mat;
      if (op === "sRGBTransferEOTF" || op === "sRGBTransferOETF") {
        const eotf = op === "sRGBTransferEOTF";
        b.output.color = b.vec4(
          (eotf ? shaderSrgbToLinear : shaderLinearToSrgb)(rgba.swizzle("xyz")),
          rgba.swizzle("w"),
        );
        mat.fragmentNode = vec4(
          (eotf ? sRGBTransferEOTF : sRGBTransferOETF)(color.rgb),
          color.a,
        );
      } else if (op === "luminance") {
        const weights = shaderWorkingLuminanceCoefficients(b, management);
        b.output.color = b.vec4(
          weights,
          shaderLuminance(rgba.swizzle("xyz"), weights),
        );
        mat.fragmentNode = vec4(
          workingLuminanceCoefficients,
          luminance(color.rgb),
        );
      } else if (op === "premultiplyAlpha" || op === "unpremultiplyAlpha") {
        const premultiply = op === "premultiplyAlpha";
        b.output.color = (
          premultiply ? shaderPremultiplyAlpha : shaderUnpremultiplyAlpha
        )(b, rgba);
        mat.fragmentNode = (
          premultiply ? premultiplyAlpha : unpremultiplyAlpha
        )(color);
      } else {
        b.output.color = shaderConvertColorSpace(b, rgba, {
          management,
          source: spec.source === undefined ? undefined : source,
          target: spec.target === undefined ? undefined : dest,
        });
        switch (op) {
          case "workingToColorSpace":
            mat.fragmentNode = workingToColorSpace(color, referenceName(dest));
            break;
          case "colorSpaceToWorking":
            mat.fragmentNode = colorSpaceToWorking(
              color,
              referenceName(source),
            );
            break;
          case "convertColorSpace":
            mat.fragmentNode = convertColorSpace(
              color,
              referenceName(source),
              referenceName(dest),
            );
            break;
          case "ColorSpaceNode":
            mat.fragmentNode = new ColorSpaceNode(
              color,
              referenceName(spec.source),
              referenceName(spec.target),
            );
            break;
        }
      }
      const graph = b.graph();
      try {
        for (const input of inputs) {
          color.value.fromArray(input);
          native.renderEffect({
            kind: "effect",
            source: inputTarget.colorTexture,
            target,
            effect: { kind: "graph", graph, uniforms: { rgba: input } },
          });
          ref.render(scene, camera);
          const actual = Array.from(
            new Float32Array(await native.readPixels(target)),
          ).slice(0, 4);
          const bytes = await ref.readRenderTargetPixelsAsync(rt, 0, 0, 1, 1);
          const reference = Array.from(bytes.slice(0, 4), (v) =>
            T.DataUtils.fromHalfFloat(v),
          );
          rows.push({
            op,
            input,
            source,
            dest,
            enabled,
            actual,
            reference,
            expected: expected(op, input, source, dest, enabled),
          });
        }
      } finally {
        mat.dispose();
      }
    }
    return rows;
  } finally {
    rc.enabled = wasEnabled;
    rc.workingColorSpace = prior;
    geo.dispose();
    originalMaterial.dispose();
    rt.dispose();
    target.dispose();
    inputTarget.dispose();
    native.dispose();
    ref.dispose();
  }
};
document.body.dataset.displayColors = "ready";
