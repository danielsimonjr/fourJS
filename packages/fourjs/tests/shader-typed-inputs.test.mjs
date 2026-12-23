import { expect, it } from "vitest";
import * as M from "@fourjs/math";
import {
  analyzeShaderGraph,
  NodeMaterial,
  NodeMaterialBuilder,
} from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

/** The r187 NodeType values. */
const NodeType = {
  BOOLEAN: "bool",
  INTEGER: "int",
  FLOAT: "float",
  VECTOR2: "vec2",
  VECTOR3: "vec3",
  VECTOR4: "vec4",
  MATRIX2: "mat2",
  MATRIX3: "mat3",
  MATRIX4: "mat4",
};

function inputValues(math) {
  return [
    [NodeType.BOOLEAN, false],
    [NodeType.BOOLEAN, true],
    [NodeType.INTEGER, -37],
    [NodeType.FLOAT, 0.25],
    [NodeType.VECTOR2, new math.Vector2(2, 3)],
    [NodeType.VECTOR3, new math.Vector3(5, 7, 11)],
    [NodeType.VECTOR4, new math.Vector4(13, 17, 19, 23)],
    [NodeType.MATRIX2, new math.Matrix2().set(1, 2, 3, 4)],
    [NodeType.MATRIX3, new math.Matrix3().set(1, 2, 3, 4, 5, 6, 7, 8, 9)],
    [
      NodeType.MATRIX4,
      new math.Matrix4().set(
        1,
        2,
        3,
        4,
        5,
        6,
        7,
        8,
        9,
        10,
        11,
        12,
        13,
        14,
        15,
        16,
      ),
    ],
  ];
}

it("round-trips literal values and precision for every r187 NodeType through InputNode and native graph data", () => {
  const native = inputValues(M);
  expect(new Set(native.map(([type]) => type))).toEqual(
    new Set(Object.values(NodeType)),
  );
  for (const [i, [type, value]] of native.entries()) {
    const explicit = type === NodeType.INTEGER ? type : undefined;
    const precision = ["low", "medium", "high"][i % 3];
    // An r187 InputNode after toJSON and deserialize.
    const restored = reference(`InputNode ${i} ${type}`);
    const b = new NodeMaterialBuilder();
    const literal = b.constant(value, { type: explicit, precision });
    if (typeof value === "object") {
      if (value.elements) value.elements[0] = 99;
      else value.x = 99;
    }
    b.output.color = b.constant([0, 0, 0, 1]);
    const material = new NodeMaterial(JSON.parse(JSON.stringify(b.graph())));
    try {
      const saved = material.graph.nodes[literal.nodeId];
      expect(saved.type).toBe(restored.type);
      expect(saved.precision).toBe(restored.precision);
      expect(saved.value).toEqual(restored.value);
      expect(b.typeOf(literal)).toBe(type === "bool" ? "float" : type);
    } finally {
      material.dispose();
    }
  }
});

it("applies r187 input precision requests to individual and block GLSL uniforms and preserves WGSL 32-bit inputs", () => {
  for (const precision of ["low", "medium", "high"]) {
    for (const gl of [true, false]) {
      // r187 declares uniform(0.5).setName("gain").setPrecision(precision) as
      // "<precision>p float gain" in GLSL and as "gain : f32" in WGSL.
      for (const block of [false, true]) {
        const b = new NodeMaterialBuilder();
        if (block) b.useUniformBlock();
        const gain = b.uniform("gain", "float", precision);
        const sourceInput = b.constant(0.25, { precision });
        b.output.color = b.vec4(gain, sourceInput, 0, 1);
        const graph = JSON.parse(JSON.stringify(b.graph()));
        expect(analyzeShaderGraph(graph).reflection.uniforms).toEqual([
          { name: "gain", type: "float", precision },
        ]);
        if (gl) {
          const fragment = emitShaderGraphGlsl(graph).fragment;
          expect(fragment).toContain(
            precision + "p " + (block ? "vec4" : "float") + " u_gain",
          );
          expect(fragment).toContain(
            precision + "p float n" + sourceInput.nodeId,
          );
        } else expect(emitShaderGraphWgsl(graph).code).toContain(" : f32 = ");
      }
    }
  }
});

it("refuses invalid precision and bool records from application JSON and conflicting aliases", () => {
  const b = new NodeMaterialBuilder();
  b.output.color = b.vec4(b.constant(true).choose(1, 0), 0, 0, 1);
  const valid = b.graph();
  for (const malformed of [
    { value: [2] },
    { value: [] },
    { precision: "arbitrary" },
  ]) {
    const graph = structuredClone(valid);
    Object.assign(graph.nodes[0], malformed);
    expect(() => analyzeShaderGraph(graph)).toThrow(/boolean input|precision/);
  }
  expect(() => b.constant(1, { type: "bool" })).toThrow(/true or false/);
  expect(() => b.constant(true, { type: "int" })).toThrow(/type bool/);
  const alias = new NodeMaterialBuilder();
  alias.output.color = alias.vec4(
    alias.uniform("gain", "float", "low"),
    alias.uniform("gain", "float", "medium"),
    0,
    1,
  );
  expect(() => alias.graph()).toThrow(/one precision/);
});
