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
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-constructors-page.json" with { type: "json" };

const recorded = recordedPage(recording);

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
  },
  {
    name: "bool",
    expected: [1, 0.125, 0.5, 1],
    native: (b) => shaderVec4(b, shaderBool(b, true), 0.125, 0.5, 1),
  },
  {
    name: "color",
    expected: [0.2, 0.4, 0.6, 1],
    native: (b) => shaderVec4(b, shaderColor(b, 0.2, 0.4, 0.6), 1),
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
  },
  {
    name: "vec4",
    expected: [0.05, 0.15, 0.35, 0.95],
    native: (b) => shaderVec4(b, shaderVec4(b, 0.05, 0.15, 0.35, 0.95)),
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
  },
  {
    name: "bvec2",
    expected: [1, 0, 0.375, 1],
    native: (b) =>
      shaderVec4(b, shaderBvec2(b, true, false).swizzle("xy"), 0.375, 1),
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
  },
  {
    name: "bvec3",
    expected: [1, 0, 1, 0.5],
    native: (b) =>
      shaderVec4(b, shaderBvec3(b, true, false, true).swizzle("xyz"), 0.5),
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
  },
  {
    name: "bvec4",
    expected: [0, 1, 0, 1],
    native: (b) => shaderVec4(b, shaderBvec4(b, false, true, false, true)),
  },
  {
    name: "mat2",
    expected: [0.38, 0.53, 0.4, 1],
    native: (b) => {
      const m = shaderMat2(b, [0.6, 0.1], [0.2, 0.7]);
      const v = m.multiply(shaderVec2(b, 0.4, 0.7));
      return shaderVec4(b, v, m.determinant(), 1);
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
  },
  {
    name: "convert",
    expected: [0.2, 0.45, 0.7, 0.15],
    native: (b) => {
      const source = shaderVec4(b, 0.2, 0.45, 0.7, 0.15);
      const rgb = shaderConvert(b, source, "vec3|color");
      return shaderVec4(b, rgb, source.swizzle("w"));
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
  },
];

window.shaderConstructorsProbe = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const target = new RenderTarget({ width: 4, height: 1 });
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
  const rows = [];
  const referenceDefined = r187("defined");
  const definedRows = [
    {
      value: 0,
      ref: referenceDefined[0],
      native: shaderDefined(0),
      expected: false,
    },
    {
      value: 0.25,
      ref: referenceDefined[1],
      native: null,
      expected: true,
    },
    {
      value: false,
      ref: referenceDefined[2],
      native: shaderDefined(false),
      expected: false,
    },
    {
      value: true,
      ref: referenceDefined[3],
      native: shaderDefined(true),
      expected: true,
    },
  ];
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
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
          const referenceBytes = r187("pixels");
          native.render(
            scene,
            [createFullscreenViewport(camera)],
            undefined,
            target,
          );
          const actual = Array.from(
            new Uint8Array(await native.readPixels(target)),
          ).slice(0, 16);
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
          });
          material.dispose();
          scene.remove(mesh);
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
    native.dispose();
  }
};

document.body.dataset.shaderConstructors = "ready";
