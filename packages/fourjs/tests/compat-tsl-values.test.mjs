import { expect, it, vi } from "vitest";
import { ShaderGraphBuilder } from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { beginShaderDrawUpdates, withShaderFrame } from "@fourjs/render";
import * as T from "../src/compat/tsl.js";
import {
  MeshBasicNodeMaterial,
  Color,
  Matrix2,
  Matrix3,
  Matrix4,
  Vector2,
  Vector3,
  Vector4,
} from "../src/compat/webgpu.js";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";

function evaluate(expression, uniforms = {}) {
  const b = new ShaderGraphBuilder("screen");
  b.output.color = T.vec4(expression).build(b);
  return evaluateScreenGraph(b.graph(), { uniforms });
}
function draw(renderer, ...materials) {
  const draw = beginShaderDrawUpdates(renderer, {});
  for (const material of materials)
    draw.beforeDraw(
      { material },
      { camera: { projectionDepthRange: "minus-one-to-one" } },
      0,
    );
}

it("builds the six numeric constants, waves and shaping functions", () => {
  for (const [node, value] of [
    [T.PI, Math.PI],
    [T.PI2, Math.PI * 2],
    [T.HALF_PI, Math.PI / 2],
    [T.TWO_PI, Math.PI * 2],
    [T.EPSILON, 1e-6],
    [T.INFINITY, 1e6],
  ])
    expect(evaluate(node)[0]).toBeCloseTo(value, 5);
  expect(evaluate(T.oscSine(0.25))[0]).toBeCloseTo(0.5);
  expect(evaluate(T.oscTriangle(0.125))[0]).toBeCloseTo(0.25);
  expect(evaluate(T.oscSquare(0.8))[0]).toBe(1);
  expect(evaluate(T.oscSawtooth(1.25))[0]).toBeCloseTo(0.25);
  expect(evaluate(T.oscSine(), { shaderTime: 0.5 })[0]).toBeCloseTo(1);
  expect(T.mx_timer()).toBe(T.time);
  const power = T.Var(2);
  const a = T.parabola(0.25, power),
    b = T.gain(0.25, power),
    c = T.pcurve(0.25, power, 1),
    d = T.sinc(0.5, power);
  T.assign(power, 5);
  expect(evaluate(a)[0]).toBeCloseTo(0.75 ** 2);
  expect(evaluate(b)[0]).toBeCloseTo(0.125);
  expect(evaluate(c)[0]).toBeCloseTo(Math.sqrt(1 / 13));
  expect(evaluate(d)[0]).toBeCloseTo(1);
  expect(evaluate(T.rand(T.vec2(0, 0)))[0]).toBe(0);
  expect(evaluate(T.inversesqrt(4))[0]).toBeCloseTo(0.5);
  expect(
    evaluate(
      T.faceforward(T.vec3(0, 0, 1), T.vec3(0, 0, -1), T.vec3(0, 0, 1)),
    ).slice(0, 3),
  ).toEqual([0, 0, 1]);
});
it("keeps direct helper calls and chained reads consistent", () => {
  const x = T.float(2),
    y = T.float(3),
    sum = x.add(y);
  expect(T.nodeObject(x)).toBe(x);
  expect(evaluate(T.nodeObject(true))[0]).toBe(1);
  expect(() =>
    T.nodeObject({
      build() {
        throw Error("foreign");
      },
    }),
  ).toThrow(/operand/);
  const seen = [];
  const chain = T.bypass(
    T.isolate(T.cache(sum)),
    T.debug(y, (_, text) => seen.push(text)),
  );
  expect(evaluate(chain)[0]).toBe(5);
  expect(seen.length).toBe(1);
  expect(evaluate(T.overrideNode(sum, x, 7))[0]).toBe(10);
  expect(
    evaluate(
      T.overrideNodes(sum, [
        [x, 7],
        [y, 4],
      ]),
    )[0],
  ).toBe(11);
  expect(evaluate(T.context(sum, { overrideNodes: [[x, 8]] }))[0]).toBe(11);
  expect(evaluate(T.split(T.vec4(1, 2, 3, 4), "brg")).slice(0, 3)).toEqual([
    3, 1, 2,
  ]);
  expect(() => T.split(x, "build")).toThrow(/component/);
  expect(evaluate(T.convert(T.vec2(4, 5), "float"))[0]).toBe(4);
  expect(evaluate(T.element(T.vec2(4, 5), 1))[0]).toBe(5);
  const v = T.Var(3);
  const before = T.Const(v);
  const i = T.increment(v),
    j = T.incrementBefore(v),
    k = T.decrement(v),
    l = T.decrementBefore(v);
  const updates = new ShaderGraphBuilder("screen");
  updates.output.color = T.vec4(i, j, k, l).build(updates);
  expect(emitShaderGraphGlsl(updates.graph()).fragment).toContain("float(");
  expect(evaluate(before)[0]).toBe(3);
  const builder = new ShaderGraphBuilder();
  expect(builder.typeOf(T.varying(x).build(builder))).toBe("float");
  expect(
    builder.typeOf(T.transformNormal(T.vec3(1, 0, 0), T.mat3()).build(builder)),
  ).toBe("vec3");
  expect(
    builder.typeOf(T.transformNormal(T.vec3(1, 0, 0)).build(builder)),
  ).toBe("vec3");
  expect(builder.typeOf(T.renderOutput(T.vec4(1)).build(builder))).toBe("vec4");
});
it("refreshes values for each material and clock values once per animation frame", () => {
  const renderer = { toneMappingExposure: 1.5 };
  const color = T.uniform(new Color(0xff0000), "color");
  const a = new MeshBasicNodeMaterial({
    colorNode: color.mul(T.toneMappingExposure),
  });
  const b = new MeshBasicNodeMaterial({
    colorNode: T.vec3(T.time, T.deltaTime, T.frameId),
  });
  const c = new MeshBasicNodeMaterial({ colorNode: T.time });
  const material = a.native,
    clock = b.native;
  expect(color.isUniformNode).toBe(true);
  expect(() => {
    color.other = 0;
  }).toThrow();
  expect(Array.from(material.getUniform("fourValue0"))).toEqual([1, 0, 0]);
  let now = 100;
  const mock = vi.spyOn(performance, "now").mockImplementation(() => now);
  try {
    color.value.g = 0.5;
    withShaderFrame(renderer, () => {
      draw(renderer, material, clock);
      now += 50;
      draw(renderer, c.native);
    });
    expect(material.getUniform("fourToneMappingExposure")[0]).toBe(1.5);
    expect(Array.from(material.getUniform("fourValue0"))).toEqual([1, 0.5, 0]);
    expect(clock.getUniform("shaderFrameId")[0]).toBe(1);
    expect(c.native.getUniform("shaderTime")[0]).toBe(
      clock.getUniform("shaderTime")[0],
    );
    color.value = new Color(0x0000ff);
    now = 350;
    draw(renderer, material, clock, c.native);
    expect(a.native).toBe(material);
    expect(Array.from(material.getUniform("fourValue0"))).toEqual([0, 0, 1]);
    expect(clock.getUniform("shaderDeltaTime")[0]).toBeCloseTo(0.25);
    expect(clock.getUniform("shaderTime")[0]).toBeCloseTo(0.25);
    expect(clock.getUniform("shaderFrameId")[0]).toBe(2);
    now = 400;
    draw(renderer, material);
    now = 425;
    draw(renderer, material);
    now = 450;
    draw(renderer, clock);
    expect(clock.getUniform("shaderFrameId")[0]).toBe(5);
    expect(clock.getUniform("shaderDeltaTime")[0]).toBeCloseTo(0.1);
  } finally {
    mock.mockRestore();
    a.dispose();
    b.dispose();
    c.dispose();
  }
});
it("validates initial and replacement uniform dimensions and indexed reads", () => {
  for (const [value, width] of [
    [1, 1],
    [new Vector2(), 2],
    [new Vector3(), 3],
    [new Vector4(), 4],
    [new Matrix2(), 4],
    [new Matrix3(), 9],
    [new Matrix4(), 16],
  ]) {
    const slot = T.uniform(value);
    const color =
      width > 4 || value instanceof Matrix2 ? slot.determinant() : slot.x;
    const material = new MeshBasicNodeMaterial({ colorNode: color });
    expect(material.native.getUniform("fourValue0")).toHaveLength(width);
    material.dispose();
  }
  const values = [2, 4];
  const table = T.uniformArray(values);
  const material = new MeshBasicNodeMaterial({
    colorNode: T.element(table, 1),
  });
  const native = material.native;
  values[1] = 7;
  draw({}, native);
  expect(native.getUniform("fourValue1")[0]).toBe(7);
  values[1] = new Vector2();
  expect(() => draw({}, native)).toThrow(/Mismatched/);
  expect(() => T.uniformArray([])).toThrow(/length/);
  expect(() => T.uniform([])).toThrow(/numeric/);
  expect(() => T.uniform(3, "vec2")).toThrow(/Mismatched/);
  expect(
    () => new MeshBasicNodeMaterial({ colorNode: T.uniform(NaN) }).native,
  ).toThrow();
  material.dispose();
});
