import { expect, it } from "vitest";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { beginShaderDrawUpdates } from "@fourjs/render";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";
import { threeAliases } from "../src/compat/aliases.js";
import { AmbientLight } from "../src/compat/three.js";
import { vec2, vec4 } from "../src/compat/tsl.js";
import { bindTslUniforms } from "../src/compat/tsl-uniforms.js";
import AmbientLightDataNode from "../src/compat/addons/tsl/lighting/data/AmbientLightDataNode.js";
import { bleach } from "../src/compat/addons/tsl/display/BleachBypass.js";
import { sepia } from "../src/compat/addons/tsl/display/Sepia.js";
import { circle } from "../src/compat/addons/tsl/display/Shape.js";
import manifest from "../package.json" with { type: "json" };

function buildGraph(expression) {
  const builder = new NodeMaterialBuilder({ name: "compat-tsl-addon-test" });
  const value = expression.build(builder);
  switch (builder.typeOf(value)) {
    case "float":
      builder.output.color = builder.vec4(value, value, value, 1);
      break;
    case "vec3":
      builder.output.color = builder.vec4(value, 1);
      break;
    default:
      builder.output.color = value;
  }
  const material = builder.build();
  bindTslUniforms(builder, material);
  expect(emitShaderGraphGlsl(material.graph).fragment).toContain("void main");
  expect(emitShaderGraphWgsl(material.graph).code).toContain("@fragment");
  return material;
}

function evaluateMaterial(material, uv) {
  const uniforms = Object.fromEntries(
    material.reflection.uniforms.map(({ name }) => [
      name,
      [...material.getUniform(name)],
    ]),
  );
  return evaluateScreenGraph(material.graph, { uniforms, uv });
}

function evaluate(expression, uv) {
  const material = buildGraph(expression);
  try {
    return evaluateMaterial(material, uv);
  } finally {
    material.dispose();
  }
}

function expectColor(actual, expected) {
  expect(actual).toEqual(expected.map((value) => expect.closeTo(value, 6)));
}

it("refreshes ambient color and intensity on the same built material", () => {
  const red = new AmbientLight(0xff0000, 0.75);
  const green = new AmbientLight(0x00ff00, 0.25);
  const ambient = new AmbientLightDataNode().setLights([red, green]);
  const terms = [];
  ambient.setup({
    context: { irradiance: { addAssign: (value) => terms.push(value) } },
  });
  expect(terms).toEqual([ambient.colorNode]);
  const material = buildGraph(ambient.setup());
  const graph = material.graph;
  const renderer = {};
  const scene = {};
  const view = { camera: { projectionDepthRange: "zero-to-one" } };
  const draw = () =>
    beginShaderDrawUpdates(renderer, scene)?.beforeDraw({ material }, view, 0);
  try {
    draw();
    expect(evaluateMaterial(material)).toEqual([0.75, 0.25, 0, 1]);
    red.intensity = 0.5;
    green.color.set(0x0000ff);
    draw();
    expect(evaluateMaterial(material)).toEqual([0.5, 0, 0.25, 1]);
    ambient.setLights([]);
    draw();
    expect(evaluateMaterial(material)).toEqual([0, 0, 0, 1]);
    expect(material.graph).toBe(graph);
    expect(ambient.isCacheable()).toBe(false);
    expect(ambient.constructor.type).toBe("AmbientLightDataNode");
  } finally {
    material.dispose();
  }
});

it("blends bleach bypass with opacity and input alpha", () => {
  const color = vec4(0.6, 0.4, 0.2, 0.75);
  expectColor(evaluate(bleach(color)), [0.535272, 0.356848, 0.178424, 0.75]);
  expectColor(
    evaluate(bleach(color, 0.5)),
    [0.567636, 0.378424, 0.189212, 0.75],
  );
  expectColor(evaluate(bleach(color, 0)), [0.6, 0.4, 0.2, 0.75]);
  expectColor(
    evaluate(bleach(vec4(0.8, 0.7, 0.6, 0.25))),
    [0.821404, 0.732106, 0.642808, 0.25],
  );
  expectColor(evaluate(bleach(vec4(0.8, 0.7, 0.6, 0))), [0.8, 0.7, 0.6, 0]);
});

it("keeps sepia values above one and preserves alpha", () => {
  expectColor(evaluate(sepia(vec4(1, 1, 1, 0.4))), [1.351, 1.203, 0.937, 0.4]);
  expectColor(
    evaluate(sepia(vec4(0.6, 0.4, 0.2, 0.75))),
    [0.5812, 0.5174, 0.403, 0.75],
  );
});

it("uses the r187 circle argument order, UV defaults, and edge values", () => {
  expect(evaluate(circle(), [0.5, 0.5])[0]).toBe(1);
  expect(evaluate(circle(), [0.875, 0.5])[0]).toBeCloseTo(0.5, 6);
  expect(evaluate(circle(), [1, 1])[0]).toBe(0);
  expect(evaluate(circle(0.4, 0.25, vec2(0.675, 0.5)))[0]).toBeCloseTo(0.5, 6);
  expect(evaluate(circle(0.5, 0, vec2(0.625, 0.5)))[0]).toBe(1);
  expect(evaluate(circle(0.5, 0, vec2(0.875, 0.5)))[0]).toBe(0);
  expect(evaluate(circle(0, 0.5, vec2(0.5, 0.5)))[0]).toBe(0);
});

it("maps each add-on to its package declaration and runtime export", () => {
  const aliases = threeAliases("fourjs-test");
  for (const route of [
    "lighting/data/AmbientLightDataNode.js",
    "display/BleachBypass.js",
    "display/Sepia.js",
    "display/Shape.js",
  ]) {
    const path = `addons/tsl/${route}`;
    expect(aliases[`three/${path}`]).toBe(`fourjs-test/compat/${path}`);
    expect(manifest.exports[`./compat/${path}`]).toEqual({
      types: `./dist/compat/${path.replace(/\.js$/, ".d.ts")}`,
      import: `./dist/compat/${path}`,
    });
  }
});
