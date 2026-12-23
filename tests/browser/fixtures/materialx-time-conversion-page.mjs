import { createMaterialXLoader } from "@fourjs/assets";
import { materialXHeightToNormal, shaderSrgbToLinear } from "@fourjs/materials";
import { Texture, withShaderFrame } from "@fourjs/render";
import { createMaterialXUnlitGraph, instantiateMaterialXSurface } from "fourJS";
import { compareMaterialXSwatches } from "./materialx-ramps-page.mjs";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/materialx-time-conversion-page.json" with { type: "json" };

const recorded = recordedPage(recording);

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
    material: async () =>
      createMaterialXUnlitGraph(await nativeFile(clockFile)),
    draw(native, draw, { time }) {
      native.renderTime = time;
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
    draw(_native, draw, value, mat) {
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
const colorCase = {
  name: "transfer",
  steps: [
    [-0.25, 0, 0.04],
    [0.040449, 0.04045, 0.040451],
    [0.24, 0.75, 1],
    [1.15, 0.5, 0.01],
  ],
  graph: (b) => shaderSrgbToLinear(b.uniform("rgb", "vec3")),
  draw(_native, draw, value, mat) {
    mat.setUniform("rgb", value);
    draw();
  },
  expected: (_u, _v, value) => value.map(transfer),
};
async function imageCase(decode, hardware) {
  const bytes = new Uint8Array([10, 11, 127, 255]);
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
  return {
    name: hardware
      ? "hardware sRGB file"
      : decode
        ? "encoded image file"
        : "identity image file",
    async material() {
      const surface = await nativeFile(xml);
      return decode
        ? instantiateMaterialXSurface(surface, () => nativeTexture)
        : createMaterialXUnlitGraph(surface, () => nativeTexture);
    },
    expected: () =>
      Array.from(bytes.slice(0, 3), (n) =>
        decode ? transfer(n / 255) : n / 255,
      ),
    dispose() {
      nativeTexture.dispose();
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
    return await compareMaterialXSwatches(
      gpu,
      [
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
      ],
      recorded,
    );
  } finally {
    files.forEach((f) => f.dispose());
  }
};
document.body.dataset.materialxTimeConversion = "ready";
