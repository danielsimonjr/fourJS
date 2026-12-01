import { expect, it } from "vitest";
import * as M from "@fourjs/math";
import {
  analyzeShaderGraph,
  NodeMaterial,
  NodeMaterialBuilder,
} from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import * as T from "three/webgpu";
import { uniform } from "three/tsl";

function inputValues(math) {
  return [
    [T.NodeType.BOOLEAN, false],
    [T.NodeType.BOOLEAN, true],
    [T.NodeType.INTEGER, -37],
    [T.NodeType.FLOAT, 0.25],
    [T.NodeType.VECTOR2, new math.Vector2(2, 3)],
    [T.NodeType.VECTOR3, new math.Vector3(5, 7, 11)],
    [T.NodeType.VECTOR4, new math.Vector4(13, 17, 19, 23)],
    [T.NodeType.MATRIX2, new math.Matrix2().set(1, 2, 3, 4)],
    [T.NodeType.MATRIX3, new math.Matrix3().set(1, 2, 3, 4, 5, 6, 7, 8, 9)],
    [
      T.NodeType.MATRIX4,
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

function components(input) {
  if (typeof input === "object")
    return input.toArray?.() ?? Array.from(input.elements);
  return [Number(input)];
}

it("round-trips literal values and precision for every r187 NodeType through InputNode and native graph data", () => {
  const reference = new T.GLSLNodeBuilder(null, {
    backend: {},
    debug: { diagnostics: {} },
  });
  reference.setShaderStage("fragment");
  const native = inputValues(M);
  const original = inputValues(T);
  expect(new Set(native.map(([type]) => type))).toEqual(
    new Set(Object.values(T.NodeType)),
  );
  for (const [i, [type, value]] of native.entries()) {
    const explicit = type === T.NodeType.INTEGER ? type : undefined;
    const precision = ["low", "medium", "high"][i % 3];
    const referenceInput = new T.InputNode(
      original[i][1],
      explicit,
    ).setPrecision(precision);
    expect(referenceInput.getInputType(reference)).toBe(type);
    const json = JSON.parse(JSON.stringify(referenceInput.toJSON()));
    const restored = new T.InputNode();
    restored.deserialize({ ...json, meta: { nodes: {} } });
    expect(restored.precision).toBe(precision);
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
      expect(saved.type).toBe(type);
      expect(saved.precision).toBe(restored.precision);
      expect(saved.value).toEqual(components(restored.value));
      expect(b.typeOf(literal)).toBe(type === "bool" ? "float" : type);
    } finally {
      material.dispose();
    }
  }
});

it("applies r187 input precision requests to individual and block GLSL uniforms and preserves WGSL 32-bit inputs", () => {
  for (const precision of ["low", "medium", "high"]) {
    for (const Reference of [T.GLSLNodeBuilder, T.WGSLNodeBuilder]) {
      const gl = Reference === T.GLSLNodeBuilder;
      const ref = new Reference(null, {
        backend: {},
        debug: { diagnostics: {} },
        hasFeature: () => false,
      });
      ref.setShaderStage("fragment");
      const input = uniform(0.5).setName("gain").setPrecision(precision);
      ref.flowStagesNode(input, "float");
      ref.getBindings();
      const source = ref.getUniforms("fragment");
      if (gl) expect(source).toContain(precision + "p float gain");
      else expect(source).toContain("gain : f32");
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
