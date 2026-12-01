import { createMaterialXLoader } from "@fourjs/assets";
import { materialXHeightToNormal, shaderSrgbToLinear } from "@fourjs/materials";
import { Texture, withShaderFrame } from "@fourjs/render";
import { createMaterialXUnlitGraph, instantiateMaterialXSurface } from "fourJS";
import * as T from "three/webgpu";
import { MaterialXLoader } from "three/addons/loaders/MaterialXLoader.js";
import {
  mx_timer,
  mx_frame,
  mx_heighttonormal,
  mx_srgb_texture_to_lin_rec709,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import { compareMaterialXSwatches } from "./materialx-ramps-page.mjs";

function documentWith(nodes, result, colorspace = "") {
  return `<materialx version="1.39" ${colorspace}>${nodes}
    <surface_unlit name="ink" type="surfaceshader"><input name="emission_color" type="color3" nodename="${result}"/></surface_unlit>
    <surfacematerial name="material" type="material"><input name="surfaceshader" type="surfaceshader" nodename="ink"/></surfacematerial></materialx>`;
}
async function nativeFile(xml) {
  return (
    await createMaterialXLoader().load(
      new Response(xml),
      "https://example.test/clock.mtlx",
    )
  ).materials[0];
}
const clockFile = documentWith(
  `
  <time name="seconds" type="float"/><frame name="index" type="float"/>
  <combine3 name="rg" type="color3"><input name="in1" type="float" nodename="seconds"/>
  <input name="in2" type="float" nodename="index"/><input name="in3" type="float" value=".25"/></combine3>`,
  "rg",
);
function clockCase(file, start) {
  const times = [0.125, 0.875, 0.875, 2.25];
  return {
    name: file ? "clock file" : "direct time and frame",
    steps: times.map((time, i) => ({ time, frame: start + i + 1 })),
    async materials() {
      const native = createMaterialXUnlitGraph(await nativeFile(clockFile));
      if (file) {
        const loader = new MaterialXLoader();
        const ref = loader.parse(clockFile).materials.material;
        loader.dispose();
        return [native, ref];
      }
      const ref = new T.MeshBasicNodeMaterial();
      ref.fragmentNode = vec4(mx_timer(), mx_frame(), 0.25, 1);
      return [native, ref];
    },
    draw(native, ref, draw, { frame, time }) {
      // Own the reference scheduler so asynchronous GPU readback cannot advance its clock between draws.
      const state = ref._nodes.nodeFrame;
      if (frame === 1) {
        ref._animation.stop();
        ref._animation.setContext({
          requestAnimationFrame: () => 1,
          cancelAnimationFrame() {},
        });
        state.frameId = 0;
        ref._animation.start();
      } else state.update();
      state.time = native.renderTime = time;
      withShaderFrame(native, () => {
        draw();
        draw();
      });
    },
    expected: (_u, _v, { time, frame }) => [time, frame, 0.25],
  };
}
function encodedNormal(x, y) {
  const len = Math.hypot(x, y, 1);
  return [x, y, 1].map((n) => 0.5 + (0.5 * n) / len);
}
function normalCase(mode) {
  const scale = uniform(1);
  return {
    name: "height " + mode,
    steps: [1, -4, 0, 8],
    graph(b) {
      const coord = b.uv();
      const height = coord.dot([2, -1.5]);
      const sampled =
        mode === "flat UV"
          ? b.constant([0, 0])
          : mode === "mirror"
            ? coord.multiply([-1, 1])
            : coord;
      return materialXHeightToNormal(
        b,
        height,
        b.uniform("s", "float"),
        sampled,
      );
    },
    reference() {
      const coord = uv();
      const sampled =
        mode === "flat UV"
          ? vec2(0)
          : mode === "mirror"
            ? coord.mul(vec2(-1, 1))
            : coord;
      return mx_heighttonormal(coord.dot(vec2(2, -1.5)), scale, sampled);
    },
    draw(_native, _ref, draw, value, mat) {
      scale.value = value;
      mat.setUniform("s", value);
      draw();
    },
    expected(_u, _v, value) {
      return mode === "flat UV"
        ? [0.5, 0.5, 1]
        : encodedNormal(
            ((mode === "mirror" ? 2 : -2) * value) / 16,
            (1.5 * value) / 16,
          );
    },
  };
}
const normalFile = documentWith(
  `<ramplr name="height" type="float"><input name="valuer" type="float" value="1"/></ramplr>
<heighttonormal name="normal" type="vector3"><input name="in" type="float" nodename="height"/></heighttonormal>`,
  "normal",
);
const transfer = (x) =>
  x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
const rgb = uniform(new T.Vector3());
const colorCase = {
  name: "transfer",
  steps: [
    [-0.25, 0, 0.04],
    [0.040449, 0.04045, 0.040451],
    [0.24, 0.75, 1],
    [1.15, 0.5, 0.01],
  ],
  graph: (b) => shaderSrgbToLinear(b.uniform("rgb", "vec3")),
  reference: () => mx_srgb_texture_to_lin_rec709(rgb),
  draw(_native, _ref, draw, value, mat) {
    rgb.value.fromArray(value);
    mat.setUniform("rgb", value);
    draw();
  },
  expected: (_u, _v, value) => value.map(transfer),
};
async function imageCase(decode, hardware) {
  const bytes = new Uint8Array([10, 11, 127, 255]);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  canvas
    .getContext("2d")
    .putImageData(new ImageData(new Uint8ClampedArray(bytes), 1, 1), 0, 0);
  const xml = documentWith(
    '<image name="paint" type="color3"><input name="file" type="filename" colorspace="srgb_texture" value="paint.png"/></image>',
    "paint",
    decode ? "" : 'colorspace="srgb_texture"',
  );
  const nativeTexture = new Texture({
    width: 1,
    height: 1,
    data: bytes,
    colorSpace: hardware ? "srgb" : "linear",
  });
  const manager = new T.LoadingManager();
  manager.setURLModifier(() => canvas.toDataURL());
  const loader = new MaterialXLoader(manager);
  return {
    name: hardware
      ? "hardware sRGB file"
      : decode
        ? "encoded image file"
        : "identity image file",
    async materials() {
      const completed = new Promise((resolve, reject) => {
        manager.onLoad = resolve;
        manager.onError = reject;
      });
      const rm = loader.parse(xml).materials.material;
      await completed;
      const surface = await nativeFile(xml);
      const m = decode
        ? instantiateMaterialXSurface(surface, () => nativeTexture)
        : createMaterialXUnlitGraph(surface, () => nativeTexture);
      return [m, rm];
    },
    expected: () =>
      Array.from(bytes.slice(0, 3), (n) =>
        decode ? transfer(n / 255) : n / 255,
      ),
    dispose() {
      nativeTexture.dispose();
      loader.dispose();
    },
  };
}
window.materialXTimeConversionProbe = async (gpu) => {
  const files = await Promise.all([
    imageCase(true, false),
    imageCase(true, true),
    imageCase(false, false),
  ]);
  try {
    return await compareMaterialXSwatches(gpu, [
      clockCase(false, 0),
      clockCase(true, 4),
      normalCase("ordinary"),
      normalCase("mirror"),
      normalCase("flat UV"),
      {
        name: "normal file",
        xml: () => normalFile,
        expected: () => encodedNormal(-1 / 16, 0),
      },
      colorCase,
      ...files,
    ]);
  } finally {
    files.forEach((f) => f.dispose());
  }
};
document.body.dataset.materialxTimeConversion = "ready";
