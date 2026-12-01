import { expect, it } from "vitest";
import * as T from "three";
import {
  getTypeFromLength,
  getTextureType,
  isArrayAsParameter,
  mergeContext,
  float,
} from "three/tsl";
import {
  ShaderFunction,
  ShaderGraphBuilder,
  shaderTypeForWidth,
  shaderTextureValueType,
  mergeShaderInputContexts,
  overrideShaderInputs,
} from "../src/index.js";

it("infers scalar, vector and matrix shader literals like r187 getTypeFromLength", () => {
  const builder = new ShaderGraphBuilder();
  for (const [width, type] of [
    [1, "float"],
    [2, "vec2"],
    [3, "vec3"],
    [4, "vec4"],
    [9, "mat3"],
    [16, "mat4"],
  ]) {
    expect(getTypeFromLength(width)).toBe(type);
    expect(shaderTypeForWidth(width)).toBe(type);
    expect(builder.typeOf(builder.constant(Array(width).fill(2)))).toBe(type);
  }
  for (const width of [0, -1, 1.5, 5, 8, Infinity, NaN]) {
    expect(getTypeFromLength(width)).toBeUndefined();
    expect(shaderTypeForWidth(width)).toBeUndefined();
  }
});

it("reports sampled storage channels and numeric kinds like r187 getTextureType", () => {
  const channelFormats = [T.RedFormat, T.RGFormat, T.RGBFormat, T.RGBAFormat];
  const integerFormats = [
    T.RedIntegerFormat,
    T.RGIntegerFormat,
    T.RGBIntegerFormat,
    T.RGBAIntegerFormat,
  ];
  for (const [suffix, dataType, prefix] of [
    ["32float", T.FloatType, ""],
    ["32sint", T.IntType, "i"],
    ["32uint", T.UnsignedIntType, "u"],
  ]) {
    for (const [i, channels] of ["r", "rg", "rgb", "rgba"].entries()) {
      const expected = i
        ? prefix + "vec" + (i + 1)
        : { "": "float", i: "int", u: "uint" }[prefix];
      const ref = new T.Texture();
      ref.format = (prefix ? integerFormats : channelFormats)[i];
      ref.type = dataType;
      expect(getTextureType(ref)).toBe(expected);
      expect(shaderTextureValueType({ format: channels + suffix })).toBe(
        expected,
      );
    }
  }
  for (const [format, channels] of [
    ["r8unorm", 1],
    ["rg8unorm", 2],
    ["bc4-r-snorm", 1],
    ["eac-r11unorm", 1],
    ["bc5-rg-unorm", 2],
    ["eac-rg11snorm", 2],
    ["bc6h-rgb-float", 3],
    ["etc2-rgb8unorm", 3],
    ["rg11b10ufloat", 3],
    ["etc2-rgba8unorm", 4],
    ["etc2-rgb8a1unorm", 4],
    ["rgb10a2unorm", 4],
    ["bgra8unorm", 4],
    ["astc-4x4-unorm", 4],
    [undefined, 4],
  ]) {
    const ref = new T.Texture();
    ref.format = channelFormats[channels - 1];
    expect(shaderTextureValueType({ format })).toBe(getTextureType(ref));
    expect(shaderTextureValueType({ format })).toBe(
      channels === 1 ? "float" : "vec" + channels,
    );
  }
  const depth = new T.DepthTexture();
  expect(getTextureType(depth)).toBe("float");
  expect(shaderTextureValueType({ format: "depth24plus-stencil8" })).toBe(
    "float",
  );
});

it("routes named and positional shader function operands like r187 isArrayAsParameter", () => {
  const source = new ShaderGraphBuilder(),
    builder = new ShaderGraphBuilder();
  const x = source.uniform("x", "float"),
    y = source.uniform("y", "float");
  const difference = x.subtract(y);
  source.output.color = source.vec4(difference, 0, 0, 1);
  const fn = new ShaderFunction({
    name: "difference",
    graph: source.graph(),
    parameters: ["x", "y"],
    result: difference.nodeId,
  });
  const first = builder.constant(7),
    second = builder.constant(2);
  expect(isArrayAsParameter([float(7), float(2)])).toBe(true);
  expect(isArrayAsParameter([7, 2])).toBe(true);
  expect(isArrayAsParameter([[1, 2]])).toBe(true);
  expect(isArrayAsParameter([{ y: float(2), x: float(7) }])).toBe(false);
  expect(isArrayAsParameter([])).toBe(false);
  const named = fn.call(builder, { y: second, x: first });
  expect(fn.call(builder, first, second)).toBe(named);
  builder.output.color = builder.vec4(named, 0, 0, 1);
  const data = builder.graph().nodes[named.nodeId];
  expect(data).toMatchObject({
    kind: "binary",
    op: "subtract",
    left: first.nodeId,
    right: second.nodeId,
  });
  expect(
    fn.call(
      builder,
      Object.assign(Object.create(null), { x: first, y: second }),
    ),
  ).toBe(named);
  for (const wrong of [
    [{ x: first }],
    [{ y: second, z: first }],
    [{ x: first, y: second }, 7],
    [7, { y: second }],
  ]) {
    expect(() => fn.call(builder, ...wrong)).toThrow(/named|positional/);
  }
});

it("composes nested shader substitutions like r187 mergeContext and selects live branches", () => {
  const source = new ShaderGraphBuilder(),
    destination = new ShaderGraphBuilder();
  const a = source.constant(1),
    b = source.constant(2),
    c = source.constant(3);
  const sum = a.add(b).add(c),
    branch = source.select("sum", sum, c);
  source.output.color = source.vec4(branch, 0, 0, 1);
  const graph = source.graph();
  const ten = destination.constant(10),
    twenty = destination.constant(20),
    thirty = destination.constant(30);
  const outer = new Map([
    [a.nodeId, ten],
    [b.nodeId, ten],
  ]);
  const inner = new Map([
    [b.nodeId, twenty],
    [c.nodeId, thirty],
  ]);
  const reference = mergeContext(
    { overrideNodes: outer, diagnostic: "outer" },
    { overrideNodes: inner, diagnostic: "inner" },
  );
  const scope = mergeShaderInputContexts(
    { overrides: outer, defines: { sum: false, debug: true } },
    { overrides: inner, defines: { sum: true } },
  );
  expect([...reference.overrideNodes]).toEqual([...scope.overrides]);
  expect(reference.diagnostic).toBe("inner");
  expect(scope.defines).toEqual({ sum: true, debug: true });
  expect(outer.get(b.nodeId)).toBe(ten);
  expect(mergeShaderInputContexts({}, { overrides: inner }).overrides).toBe(
    inner,
  );
  expect(
    mergeShaderInputContexts({ overrides: inner }, { overrides: inner })
      .overrides,
  ).toBe(
    mergeContext({ overrideNodes: inner }, { overrideNodes: inner })
      .overrideNodes,
  );
  expect(mergeShaderInputContexts({}, {})).toEqual({});
  const evaluate = (context) => {
    const expression = overrideShaderInputs(
      destination,
      graph,
      branch.nodeId,
      context,
    );
    destination.output.color = destination.vec4(expression, 0, 0, 1);
    const nodes = destination.graph().nodes;
    const read = (id) => {
      const n = nodes[id];
      return n.kind === "constant" ? n.value[0] : read(n.left) + read(n.right);
    };
    return read(expression.nodeId);
  };
  expect(evaluate(scope)).toBe(60);
  expect(evaluate({ overrides: outer, defines: { sum: false } })).toBe(3);
});
