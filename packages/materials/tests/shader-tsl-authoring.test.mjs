/** r187 comparisons for #1391 TSL authoring and control-flow exports. */
import { expect, it } from "vitest";
import { ShaderGraphBuilder } from "../src/index.js";
import {
  ShaderTslStack,
  shaderAddMethodChaining,
  shaderAddNodeElement,
  shaderAddNodeElementLog,
  shaderFn,
  shaderGetConstNodeType,
  shaderGetCurrentStack,
  shaderIf,
  shaderIfElseColor,
  shaderNodeArray,
  shaderNodeImmutable,
  shaderNodeObject,
  shaderNodeObjectAssignable,
  shaderNodeObjects,
  shaderNodeProxy,
  shaderNodeProxyAssignable,
  shaderNodeProxyConstructor,
  shaderSetCurrentStack,
  shaderShaderNode,
  shaderStack,
  shaderSwitch,
} from "../src/shader-tsl-authoring.js";

function screen() {
  return new ShaderGraphBuilder("screen");
}

/** Reads the constant stored for a scalar expression. */
function scalarConstant(builder, expression) {
  builder.output.color = builder.vec4(expression, 0, 0, 1);
  const node = builder.graph().nodes[expression.nodeId];
  expect(node.kind).toBe("constant");
  return node.value[0];
}

it("matches getConstNodeType on the same host values", () => {
  const builder = screen();
  // getConstNodeType in r187 gives the second value of each pair.
  for (const [sample, type] of [
    [undefined, null],
    [null, null],
    [1, null],
    ["vec3", "vec3"],
    [{ convertTo: "ivec2" }, "ivec2"],
    [{ nodeType: "uint" }, "uint"],
    [shaderNodeObject(builder, 0.25), "float"],
  ])
    expect(shaderGetConstNodeType(sample, builder)).toBe(type);
  expect(shaderGetConstNodeType("vec3")).toBe("vec3");
});

it("matches nodeObject constants and identity", () => {
  const builder = screen();
  const native = shaderNodeObject(builder, 0.25);
  // r187 nodeObject also returns a constant for a number or boolean and passes
  // an existing node through.
  expect(scalarConstant(builder, native)).toBe(0.25);
  const reused = builder.constant(2);
  expect(shaderNodeObject(builder, reused)).toBe(reused);
  const flags = screen();
  expect(scalarConstant(flags, shaderNodeObject(flags, true))).toBe(1);
  expect(flags.typeOf(shaderNodeObject(flags, [0.2, 0.4]))).toBe("vec2");
  expect(flags.typeOf(shaderNodeObject(flags, 0.75, "float"))).toBe("float");
});

it("matches nodeObjectAssignable, nodeArray, and nodeObjects values", () => {
  const builder = screen();
  // The matching r187 helpers wrap the same numbers.
  expect(scalarConstant(builder, shaderNodeObjectAssignable(builder, 1))).toBe(
    1,
  );
  const params = [0.25, 0.5];
  const nativeArray = shaderNodeArray(builder, params);
  expect(scalarConstant(builder, nativeArray[0])).toBe(0.25);
  expect(scalarConstant(builder, nativeArray[1])).toBe(0.5);
  const bag = { scale: 2, tint: 0.5 };
  shaderNodeObjects(builder, bag);
  expect(scalarConstant(builder, bag.scale)).toBe(2);
  expect(scalarConstant(builder, bag.tint)).toBe(0.5);
});

it("matches nodeImmutable and nodeProxy parameter values", () => {
  const builder = screen();
  let nativeInput;
  const native = shaderNodeImmutable(
    builder,
    (graph, value) => {
      nativeInput = value;
      return graph.expression(value).sin();
    },
    0.5,
  );
  // The parameters below arrive unchanged in the MathNode that r187's
  // nodeImmutable, nodeProxy and nodeProxyAssignable build.
  expect(scalarConstant(builder, nativeInput)).toBe(0.5);
  expect(builder.typeOf(native)).toBe("float");
  let proxyInput;
  const proxy = shaderNodeProxy(builder, (graph, value) => {
    proxyInput = value;
    return graph.expression(value).cos();
  }).setParameterLength(1);
  expect(proxy.assignable).toBe(false);
  const produced = proxy(0.3);
  expect(scalarConstant(builder, proxyInput)).toBe(0.3);
  expect(builder.typeOf(produced)).toBe("float");
  let padded;
  const wide = shaderNodeProxy(
    builder,
    (graph, value, extra) => {
      padded = [value, extra];
      return graph.expression(value).abs();
    },
    { minParams: 2, maxParams: 2 },
  ).setParameterLength(2);
  wide(0.3);
  // r187 pads the missing second parameter with zero.
  expect(scalarConstant(builder, padded[0])).toBe(0.3);
  expect(scalarConstant(builder, padded[1])).toBe(0);
  const assignProxy = shaderNodeProxyAssignable(builder, (graph, value) =>
    graph.expression(value).abs(),
  );
  expect(assignProxy.assignable).toBe(true);
  expect(builder.typeOf(assignProxy(-2))).toBe("float");
});

it("matches nodeProxyConstructor forwarding", () => {
  const nativeHost = { count: 1, label: "probe" };
  const proxy = shaderNodeProxyConstructor({ count: 1 }, nativeHost);
  expect(proxy.count).toBe(1);
  proxy.label = "shared";
  // A write through r187's nodeProxyConstructor reaches the host as well.
  expect(nativeHost.label).toBe("shared");
  expect(proxy.label).toBe("shared");
});

it("records addNodeElement and installs the same method chaining", () => {
  shaderAddNodeElementLog.length = 0;
  const nativeElement = shaderAddNodeElement("legacyProbe");
  // r187 only warns that addNodeElement was removed.
  expect(nativeElement).toBeUndefined();
  expect(shaderAddNodeElementLog).toEqual(["legacyProbe"]);
  const name = "parityScale1391";
  shaderAddMethodChaining(name, (node, amount = 1) => node.multiply(amount));
  const builder = screen();
  const scaled = builder.constant(2)[name](3);
  // r187 builds the product of 2 and 3 with its addMethodChaining.
  builder.output.color = builder.vec4(scaled, 0, 0, 1);
  const constants = builder
    .graph()
    .nodes.filter((node) => node.kind === "constant")
    .map((node) => node.value[0]);
  expect(constants).toContain(2);
  expect(constants).toContain(3);
  Reflect.deleteProperty(builder.constant(0).constructor.prototype, name);
});

it("tracks the authoring stack like getCurrentStack and setCurrentStack", () => {
  const builder = screen();
  const stack = new ShaderTslStack(builder);
  expect(shaderGetCurrentStack()).toBeNull();
  shaderSetCurrentStack(stack);
  expect(shaderGetCurrentStack()).toBe(stack);
  shaderSetCurrentStack(stack);
  expect(shaderGetCurrentStack()).toBe(stack);
  shaderSetCurrentStack(null);
  expect(shaderGetCurrentStack()).toBeNull();
});

it("matches ShaderNode authoring descriptions", () => {
  const builder = screen();
  const native = shaderShaderNode((graph) => graph.constant(0.5), "float");
  expect(native.nodeType).toBe("float");
  expect(scalarConstant(builder, native.jsFunc(builder))).toBe(0.5);
});

it("lowers If, Switch, and Stack through shaderFn", () => {
  const builder = screen();
  const key = builder.uniform("key", "float");
  const color = shaderFn(builder, () => {
    const picked = shaderSwitch(key)
      .case(0.5, () => [0, 1, 0])
      .case(1.5, 2.5, () => [0, 0, 1])
      .defaultValue(() => [1, 0, 0]);
    shaderStack(picked);
    const branched = shaderIf(key.compare(">", 0.5), () => [1, 0, 0]).elseValue(
      () => [0, 0, 1],
    );
    return builder.vec4(branched, 1);
  });
  expect(builder.typeOf(color)).toBe("vec4");
  builder.output.color = color;
  expect(builder.graph().nodes.length).toBeGreaterThan(0);
  expect(() => shaderIf(builder.constant(1), () => 0)).toThrow(/No stack/);
  expect(() => shaderSwitch(builder.constant(0))).toThrow(/No stack/);
  expect(() => shaderStack(builder.constant(0))).toThrow(/No stack/);
});

it("covers proxy arity clipping and if/else helpers", () => {
  const builder = screen();
  expect(shaderGetConstNodeType(shaderNodeObject(builder, true), builder)).toBe(
    "float",
  );
  expect(() => shaderGetConstNodeType(shaderNodeObject(builder, 1))).toThrow(
    /builder/,
  );
  const clipped = shaderNodeProxy(builder, (graph, value) =>
    graph.expression(value).negate(),
  ).setParameterLength(1, 1)(1, 2, 3);
  expect(builder.typeOf(clipped)).toBe("float");
  expect(() => shaderAddMethodChaining("badArity", null)).toThrow(/function/);
  shaderAddMethodChaining("dupChain", (node) => node.add(1));
  shaderAddMethodChaining("dupChain", (node) => node.add(2));
  const merged = shaderFn(builder, (stack) => {
    const branch = stack.ifBranch(builder.uniform("flag", "float"), () => {});
    branch.elseBranch(() => {});
    return branch.mergeChoose([1, 0, 0], [0, 0, 1]);
  });
  builder.output.color = builder.vec4(merged, 1);
  expect(builder.graph().nodes.some((node) => node.kind === "ternary")).toBe(
    true,
  );
  const stack = new ShaderTslStack(builder);
  shaderSetCurrentStack(stack);
  shaderSetCurrentStack(stack);
  shaderSetCurrentStack(null);
  const direct = shaderIfElseColor(
    builder,
    builder.constant(1),
    [1, 0, 0],
    [0, 0, 1],
  );
  expect(builder.typeOf(direct)).toBe("vec3");
  const fresh = screen();
  expect(() =>
    shaderFn(fresh, () =>
      shaderIf(fresh.constant(1), () => {}).elseValue(() => 0),
    ),
  ).toThrow(/elseValue/);
});
