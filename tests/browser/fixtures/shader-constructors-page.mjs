import { planeGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  shaderBool,
  shaderBvec2,
  shaderBvec3,
  shaderBvec4,
  shaderColor,
  shaderConvert,
  shaderDefined,
  shaderElement,
  shaderFloat,
  shaderInt,
  shaderIvec2,
  shaderIvec3,
  shaderIvec4,
  shaderMat2,
  shaderMat3,
  shaderMat4,
  shaderSplit,
  shaderUint,
  shaderUvec2,
  shaderUvec3,
  shaderUvec4,
  shaderVec2,
  shaderVec3,
  shaderVec4,
} from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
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
  resolveWorldTransforms,
} from "@fourjs/scene";
import * as T from "three/webgpu";
import {
  bool,
  bvec2,
  bvec3,
  bvec4,
  color,
  convert,
  defined,
  element,
  float,
  int,
  ivec2,
  ivec3,
  ivec4,
  mat2,
  mat3,
  mat4,
  split,
  uint,
  uniform,
  uvec2,
  uvec3,
  uvec4,
  uniformArray,
  vec2,
  vec3,
  vec4,
} from "three/tsl";

/**
 * Map a signed or zero integer lane into (0, 1) before an unorm write.
 * @param {import("@fourjs/materials").ShaderExpression} value
 * @param {number} bias
 * @param {number} scale
 */
function encodeLane(value, bias, scale) {
  return value.add(bias).multiply(scale);
}

/** Individual r187 binding exercised by each named comparison row. */
const caseRows = [
  {
    name: "float",
    expected: [0.375, 0.625, 0.25, 1],
    native: (b) => shaderVec4(b, shaderFloat(b, 0.375), 0.625, 0.25, 1),
    reference: () => vec4(float(0.375), 0.625, 0.25, 1),
  },
  {
    name: "int",
    expected: [0.2, 0.5, 0.25, 1],
    native: (b) =>
      shaderVec4(
        b,
        encodeLane(b.packed("intToFloat", shaderInt(b, -2)), 4, 0.1),
        0.5,
        0.25,
        1,
      ),
    reference: () =>
      vec4(convert(int(-2), "float").add(4).mul(0.1), 0.5, 0.25, 1),
  },
  {
    name: "uint",
    expected: [0.3, 0.5, 0.25, 1],
    native: (b) =>
      shaderVec4(
        b,
        encodeLane(b.packed("uintToFloat", shaderUint(b, 3)), 0, 0.1),
        0.5,
        0.25,
        1,
      ),
    reference: () => vec4(convert(uint(3), "float").mul(0.1), 0.5, 0.25, 1),
  },
  {
    name: "bool",
    expected: [1, 0.125, 0.5, 1],
    native: (b) => shaderVec4(b, shaderBool(b, true), 0.125, 0.5, 1),
    reference: () => vec4(bool(true), 0.125, 0.5, 1),
  },
  {
    name: "color",
    expected: [0.2, 0.4, 0.6, 1],
    native: (b) => shaderVec4(b, shaderColor(b, 0.2, 0.4, 0.6), 1),
    reference: () => vec4(color(0.2, 0.4, 0.6), 1),
  },
  {
    name: "vec2",
    expected: [0.15, 0.325, 0.75, 1],
    native: (b) => {
      const v = shaderVec2(b, 0.15, -0.35);
      return shaderVec4(
        b,
        v.swizzle("x"),
        encodeLane(v.swizzle("y"), 1, 0.5),
        0.75,
        1,
      );
    },
    reference: () => {
      const v = vec2(0.15, -0.35);
      return vec4(v.x, v.y.add(1).mul(0.5), 0.75, 1);
    },
  },
  {
    name: "vec3",
    expected: [0.2, 0.45, 0.4, 1],
    native: (b) => {
      const v = shaderVec3(b, 0.2, 0.45, -0.1);
      return shaderVec4(
        b,
        v.swizzle("xy"),
        encodeLane(v.swizzle("z"), 0.5, 1),
        1,
      );
    },
    reference: () => {
      const v = vec3(0.2, 0.45, -0.1);
      return vec4(v.xy, v.z.add(0.5), 1);
    },
  },
  {
    name: "vec4",
    expected: [0.05, 0.15, 0.35, 0.95],
    native: (b) => shaderVec4(b, shaderVec4(b, 0.05, 0.15, 0.35, 0.95)),
    reference: () => vec4(vec4(0.05, 0.15, 0.35, 0.95)),
  },
  {
    name: "ivec2",
    expected: [0.2, 0.9, 0.25, 1],
    native: (b) =>
      shaderVec4(
        b,
        encodeLane(
          b.packed("ivec2ToFloat", shaderIvec2(b, -2, 5)),
          4,
          0.1,
        ).swizzle("xy"),
        0.25,
        1,
      ),
    reference: () =>
      vec4(convert(ivec2(-2, 5), "vec2").add(4).mul(0.1), 0.25, 1),
  },
  {
    name: "uvec2",
    expected: [0.2, 0.4, 0.25, 1],
    native: (b) =>
      shaderVec4(
        b,
        encodeLane(
          b.packed("uvec2ToFloat", shaderUvec2(b, 1, 3)),
          1,
          0.1,
        ).swizzle("xy"),
        0.25,
        1,
      ),
    reference: () =>
      vec4(convert(uvec2(1, 3), "vec2").add(1).mul(0.1), 0.25, 1),
  },
  {
    name: "bvec2",
    expected: [1, 0, 0.375, 1],
    native: (b) =>
      shaderVec4(b, shaderBvec2(b, true, false).swizzle("xy"), 0.375, 1),
    reference: () => vec4(bvec2(true, false), 0.375, 1),
  },
  {
    name: "ivec3",
    expected: [0.1, 0.4, 0.6, 1],
    native: (b) =>
      shaderVec4(
        b,
        encodeLane(b.packed("ivec3ToFloat", shaderIvec3(b, -1, 2, 4)), 2, 0.1),
        1,
      ),
    reference: () =>
      vec4(
        convert(ivec3(-1, 2, 4), "vec3")
          .add(2)
          .mul(0.1),
        1,
      ),
  },
  {
    name: "uvec3",
    expected: [0.1, 0.3, 0.6, 1],
    native: (b) =>
      shaderVec4(
        b,
        encodeLane(b.packed("uvec3ToFloat", shaderUvec3(b, 0, 2, 5)), 1, 0.1),
        1,
      ),
    reference: () =>
      vec4(
        convert(uvec3(0, 2, 5), "vec3")
          .add(1)
          .mul(0.1),
        1,
      ),
  },
  {
    name: "bvec3",
    expected: [1, 0, 1, 0.5],
    native: (b) =>
      shaderVec4(b, shaderBvec3(b, true, false, true).swizzle("xyz"), 0.5),
    reference: () => vec4(bvec3(true, false, true), 0.5),
  },
  {
    name: "ivec4",
    expected: [0.1, 0.5, 0.6, 0.4],
    native: (b) =>
      shaderVec4(
        b,
        encodeLane(
          b.packed("ivec4ToFloat", shaderIvec4(b, -3, 1, 2, 0)),
          4,
          0.1,
        ),
      ),
    reference: () =>
      vec4(
        convert(ivec4(-3, 1, 2, 0), "vec4")
          .add(4)
          .mul(0.1),
      ),
  },
  {
    name: "uvec4",
    expected: [0.2, 0.1, 0.5, 0.3],
    native: (b) =>
      shaderVec4(
        b,
        encodeLane(
          b.packed("uvec4ToFloat", shaderUvec4(b, 1, 0, 4, 2)),
          1,
          0.1,
        ),
      ),
    reference: () =>
      vec4(
        convert(uvec4(1, 0, 4, 2), "vec4")
          .add(1)
          .mul(0.1),
      ),
  },
  {
    name: "bvec4",
    expected: [0, 1, 0, 1],
    native: (b) => shaderVec4(b, shaderBvec4(b, false, true, false, true)),
    reference: () => vec4(bvec4(false, true, false, true)),
  },
  {
    name: "mat2",
    expected: [0.38, 0.53, 0.4, 1],
    native: (b) => {
      const m = shaderMat2(b, [0.6, 0.1], [0.2, 0.7]);
      const v = m.multiply(shaderVec2(b, 0.4, 0.7));
      return shaderVec4(b, v, m.determinant(), 1);
    },
    reference: () => {
      const m = mat2(vec2(0.6, 0.1), vec2(0.2, 0.7));
      const v = m.mul(vec2(0.4, 0.7));
      return vec4(v, m.determinant(), 1);
    },
  },
  {
    name: "mat3",
    expected: [0.2, 0.4, 1, 1],
    native: (b) => {
      const m = shaderMat3(b, [1, 0, 0], [0, 1, 0], [0, 0, 1.25]);
      const v = m.multiply(shaderVec3(b, 0.2, 0.4, 0.8));
      return shaderVec4(b, v, 1);
    },
    reference: () => {
      const m = mat3(vec3(1, 0, 0), vec3(0, 1, 0), vec3(0, 0, 1.25));
      return vec4(m.mul(vec3(0.2, 0.4, 0.8)), 1);
    },
  },
  {
    name: "mat4",
    expected: [0.3, 0.4, 0.95, 1],
    native: (b) => {
      const m = shaderMat4(
        b,
        shaderVec4(b, 1, 0, 0, 0),
        shaderVec4(b, 0, 1, 0, 0),
        shaderVec4(b, 0, 0, 1, 0),
        shaderVec4(b, 0.05, -0.1, 0.2, 1),
      );
      return shaderVec4(b, m.multiply(shaderVec4(b, 0.25, 0.5, 0.75, 1)));
    },
    reference: () => {
      const m = mat4(
        vec4(1, 0, 0, 0),
        vec4(0, 1, 0, 0),
        vec4(0, 0, 1, 0),
        vec4(0.05, -0.1, 0.2, 1),
      );
      return m.mul(vec4(0.25, 0.5, 0.75, 1));
    },
  },
  {
    name: "convert",
    expected: [0.2, 0.45, 0.7, 0.15],
    native: (b) => {
      const source = shaderVec4(b, 0.2, 0.45, 0.7, 0.15);
      const rgb = shaderConvert(b, source, "vec3|color");
      return shaderVec4(b, rgb, source.swizzle("w"));
    },
    reference: () => {
      const source = vec4(0.2, 0.45, 0.7, 0.15);
      return vec4(convert(source, "vec3|color"), source.w);
    },
  },
  {
    name: "split",
    expected: [0.15, 0.35, 0.95, 0.625],
    native: (b) =>
      shaderVec4(
        b,
        shaderSplit(b, shaderVec4(b, 0.05, 0.15, 0.35, 0.95), "yzw"),
        0.625,
      ),
    reference: () => vec4(split(vec4(0.05, 0.15, 0.35, 0.95), "yzw"), 0.625),
  },
  {
    name: "element",
    expected: [0.45, 0.55, 0.65, 1],
    native: (b) => {
      const table = [
        shaderVec4(b, 0.1, 0.2, 0.3, 1),
        shaderVec4(b, 0.45, 0.55, 0.65, 1),
        shaderVec4(b, 0.8, 0.7, 0.6, 1),
      ];
      return shaderElement(b, table, shaderFloat(b, 1));
    },
    reference: () => {
      const table = uniformArray(
        [
          new T.Vector4(0.1, 0.2, 0.3, 1),
          new T.Vector4(0.45, 0.55, 0.65, 1),
          new T.Vector4(0.8, 0.7, 0.6, 1),
        ],
        "vec4",
      );
      return element(table, float(1));
    },
  },
];

window.shaderConstructorsProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const reference = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  const target = new RenderTarget({ width: 4, height: 1 }),
    rt = new T.RenderTarget(4, 1);
  rt.texture.colorSpace = T.NoColorSpace;
  const geometry = planeGeometry({ width: 2, height: 2 });
  const scene = new Scene();
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  scene.add(camera);
  const rs = new T.Scene(),
    rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  rc.position.z = 2;
  const rg = new T.PlaneGeometry(2, 2);
  const rows = [];
  const definedRows = [
    { value: 0, ref: defined(0), native: shaderDefined(0), expected: false },
    {
      value: 0.25,
      ref: defined(float(0.25)),
      native: null,
      expected: true,
    },
    {
      value: false,
      ref: defined(false),
      native: shaderDefined(false),
      expected: false,
    },
    {
      value: true,
      ref: defined(true),
      native: shaderDefined(true),
      expected: true,
    },
  ];
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    await reference.init();
    for (const row of caseRows) {
      const gates = row.gate ?? [0];
      for (const gate of gates) {
        try {
          const b = new NodeMaterialBuilder();
          const color = row.native(b);
          b.output.color = color;
          const material = b.build();
          const mesh = new Mesh(geometry, material);
          scene.add(mesh);
          resolveWorldTransforms(scene);
          const refMat = new T.MeshBasicNodeMaterial();
          refMat.fragmentNode = row.reference();
          const refMesh = new T.Mesh(rg, refMat);
          rs.add(refMesh);
          reference.setRenderTarget(rt);
          reference.render(rs, rc);
          const oracle = await reference.readRenderTargetPixelsAsync(
            rt,
            0,
            gpu ? rt.height - 1 : 0,
            4,
            1,
          );
          native.render(
            scene,
            [createFullscreenViewport(camera)],
            undefined,
            target,
          );
          const actual = Array.from(
            new Uint8Array(await native.readPixels(target)),
          ).slice(0, 16);
          const referenceBytes = Array.from(oracle).slice(0, 16);
          let max = 0;
          let cpu = 0;
          for (let i = 0; i < actual.length; i++) {
            max = Math.max(max, Math.abs(actual[i] - referenceBytes[i]) / 255);
            const lane = row.expected[i % 4];
            cpu = Math.max(cpu, Math.abs(actual[i] / 255 - lane));
            cpu = Math.max(cpu, Math.abs(referenceBytes[i] / 255 - lane));
          }
          rows.push({
            name: row.name,
            gate,
            max,
            cpu,
            actual,
            reference: referenceBytes,
          });
          material.dispose();
          scene.remove(mesh);
          rs.remove(refMesh);
          refMat.dispose();
        } catch (error) {
          const message =
            error instanceof Error ? error.message : String(error);
          throw new Error(`constructor row "${row.name}": ${message}`);
        }
      }
    }
    const authoring = new NodeMaterialBuilder();
    definedRows[1].native = shaderDefined(
      shaderFloat(authoring, 0.25),
      authoring,
    );
    return { rows, defined: definedRows };
  } finally {
    geometry.dispose();
    target.dispose();
    rt.dispose();
    rg.dispose();
    native.dispose();
    await reference.dispose();
  }
};

document.body.dataset.shaderConstructors = "ready";
