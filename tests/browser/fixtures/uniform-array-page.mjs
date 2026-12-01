import { structGraphs, compareStructPacking } from "./shader-struct-cases.mjs";
import * as T from "three/webgpu";
import {
  uniform,
  uniformArray,
  uv,
  vec2,
  vec3,
  vec4,
  uint,
  unpack4xU8,
} from "three/tsl";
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

const constructors = {
  vec2: T.Vector2,
  vec3: T.Vector3,
  vec4: T.Vector4,
  ivec2: T.Vector2,
  ivec3: T.Vector3,
  ivec4: T.Vector4,
  uvec2: T.Vector2,
  uvec3: T.Vector3,
  uvec4: T.Vector4,
  color: T.Color,
  mat2: T.Matrix2,
  mat3: T.Matrix3,
  mat4: T.Matrix4,
};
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
function referenceColor(v, type) {
  if (type === "int" || type === "uint")
    return vec4(unpack4xU8(uint(v))).div(255);
  if (type.startsWith("mat")) {
    const n = Number(type.at(-1)),
      make = [vec2, vec3, vec4][n - 2];
    v = v.mul(make(...[0.2, 0.3, 0.1, 0.4].slice(0, n)));
    type = "vec" + n;
  }
  if (vectorToFloat[type]) {
    v = [vec2, vec3, vec4][widths[type] - 2](v).div(256).add(0.4);
    type = "vec" + widths[type];
  }
  if (type === "float") return vec4(v, v, v, 1);
  if (type === "vec2") return vec4(v, 0, 1);
  return type === "vec4" ? v : vec4(v, 1);
}
async function probe(gpu, structs = false) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const reference = new T.WebGPURenderer({ forceWebGL: !gpu });
  await reference.init();
  const ng = planeGeometry({ width: 2, height: 2 }),
    rg = new T.PlaneGeometry(2, 2);
  const ns = new Scene(),
    rs = new T.Scene(),
    target = new RenderTarget({ width: 4, height: 1 }),
    rt = new T.RenderTarget(4, 1);
  rt.texture.colorSpace = T.NoColorSpace;
  const camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    }),
    rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = rc.position.z = 2;
  const result = [];
  async function compare(material, node, phases, update) {
    const rm = new T.MeshBasicNodeMaterial();
    rm.fragmentNode = node;
    const mesh = new Mesh(ng, material),
      refMesh = new T.Mesh(rg, rm);
    ns.add(mesh);
    rs.add(refMesh);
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
        reference.setRenderTarget(rt);
        reference.render(rs, rc);
        const actual = [...new Uint8Array(await native.readPixels(target))];
        const expected = [
          ...(await reference.readRenderTargetPixelsAsync(rt, 0, 0, 4, 1)),
        ].slice(0, 16);
        result.push({ ...label, actual, expected });
      }
    } finally {
      ns.remove(mesh);
      rs.remove(refMesh);
      material.dispose();
      rm.dispose();
    }
  }
  try {
    if (structs) {
      for (const explicit of [false, true]) {
        const phase = uniform(0);
        const { material, reference: node } = structGraphs(explicit, phase);
        await compare(material, node, [0, 1, 3], (shift) => {
          phase.value = shift;
          material.setUniform("phase", shift);
          return { explicit, shift };
        });
      }
      return {
        frames: result,
        packed: gpu ? await compareStructPacking(reference) : null,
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
      const convert = (row) =>
        constructors[type] ? new constructors[type]().fromArray(row) : row[0];
      const refArray = uniformArray(values(type, 0).map(convert), type);
      const node = referenceColor(
        refArray.element(uv().x.mul(4).toInt()),
        type,
      );
      await compare(material, node, [0, 1], (phase) => {
        const rows = values(type, phase);
        array.set(material, rows.flat());
        refArray.array = rows.map(convert);
        return { type, phase };
      });
    }
    return result;
  } finally {
    for (const r of [ng, rg, rt, target, native]) r.dispose();
    await reference.dispose();
  }
}
window.uniformArrayProbe = probe;
document.body.dataset.uniformArray = "ready";
