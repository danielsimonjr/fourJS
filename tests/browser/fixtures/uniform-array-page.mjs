import { structGraph, compareStructPacking } from "./shader-struct-cases.mjs";
import { NodeMaterialBuilder, ShaderUniformArray } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import { planeGeometry } from "@fourjs/geometry";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/uniform-array-page.json" with { type: "json" };

const recorded = recordedPage(recording);

const widths = {
  float: 1,
  int: 1,
  uint: 1,
  vec2: 2,
  vec3: 3,
  vec4: 4,
  ivec2: 2,
  ivec3: 3,
  ivec4: 4,
  uvec2: 2,
  uvec3: 3,
  uvec4: 4,
  color: 3,
  mat2: 4,
  mat3: 9,
  mat4: 16,
};
const vectorToFloat = {
  ivec2: "ivec2ToFloat",
  ivec3: "ivec3ToFloat",
  ivec4: "ivec4ToFloat",
  uvec2: "uvec2ToFloat",
  uvec3: "uvec3ToFloat",
  uvec4: "uvec4ToFloat",
};
function values(type, phase) {
  return Array.from({ length: 4 }, (_, i) =>
    Array.from({ length: widths[type] }, (_, lane) => {
      const cell = (i + phase) % 4;
      if (type === "int") return [-2147483648, -1, 16777217, 2147483647][cell];
      if (type === "uint")
        return [4294967295, 0x7fbad013, 16777217, 0x80000001][cell];
      if (type.startsWith("ivec")) return (cell - 2) * 31 + 9 * lane;
      if (type.startsWith("uvec")) return cell * 37 + 7 * lane;
      return (1 + ((cell * 7 + lane * 3) % 23)) / 32;
    }),
  );
}
function nativeColor(b, v, type) {
  if (type === "int" || type === "uint") {
    const word = type === "int" ? b.bitcast(v, "uint") : v;
    return b.packed("uvec4ToFloat", b.packed("unpack4xU8", word)).divide(255);
  }
  if (type.startsWith("mat")) {
    const n = Number(type.at(-1));
    v = v.multiply([0.2, 0.3, 0.1, 0.4].slice(0, n));
    type = "vec" + n;
  }
  if (vectorToFloat[type]) {
    v = b.packed(vectorToFloat[type], v).divide(256).add(0.4);
    type = "vec" + widths[type];
  }
  if (type === "float") return b.vec4(v, v, v, 1);
  if (type === "vec2") return b.vec4(v, 0, 1);
  if (type === "vec4") return v;
  return b.vec4(v, 1);
}
async function probe(gpu, structs = false) {
  const r187 = recorded.inOrder(
    `${gpu ? "webgpu" : "webgl"} ${structs ? "structs" : "arrays"}`,
  );
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const ng = planeGeometry({ width: 2, height: 2 });
  const ns = new Scene(),
    target = new RenderTarget({ width: 4, height: 1 });
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  const result = [];
  async function compare(material, phases, update) {
    const mesh = new Mesh(ng, material);
    ns.add(mesh);
    resolveWorldTransforms(ns);
    try {
      for (const phase of phases) {
        const label = update(phase);
        native.render(
          ns,
          [createFullscreenViewport(camera)],
          undefined,
          target,
        );
        const actual = [...new Uint8Array(await native.readPixels(target))];
        const expected = r187("pixels");
        result.push({ ...label, actual, expected });
      }
    } finally {
      ns.remove(mesh);
      material.dispose();
    }
  }
  try {
    if (structs) {
      for (const explicit of [false, true]) {
        const material = structGraph();
        await compare(material, [0, 1, 3], (shift) => {
          material.setUniform("phase", shift);
          return { explicit, shift };
        });
      }
      return {
        frames: result,
        packed: gpu ? await compareStructPacking(recorded) : null,
      };
    }
    for (const type of Object.keys(widths)) {
      const b = new NodeMaterialBuilder(),
        array = new ShaderUniformArray(
          "table",
          type === "color" ? "vec3" : type,
          4,
        );
      const idx = b.uv().swizzle("x").multiply(4);
      b.output.color = nativeColor(b, array.element(b, idx), type);
      const material = b.build();
      await compare(material, [0, 1], (phase) => {
        const rows = values(type, phase);
        array.set(material, rows.flat());
        return { type, phase };
      });
    }
    return result;
  } finally {
    for (const r of [ng, target, native]) r.dispose();
  }
}
window.uniformArrayProbe = probe;
document.body.dataset.uniformArray = "ready";
