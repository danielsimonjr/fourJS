/** Direct r187 comparisons for #1391 TSL authoring and control-flow exports. */
import { expect, it } from "vitest";
import {
  If,
  Stack,
  Switch,
  ShaderNode,
  addMethodChaining,
  addNodeElement,
  float,
  getConstNodeType,
  getCurrentStack,
  nodeArray,
  nodeImmutable,
  nodeObject,
  nodeObjectAssignable,
  nodeObjects,
  nodeProxy,
  nodeProxyAssignable,
  nodeProxyConstructor,
  setCurrentStack,
} from "three/tsl";
import { MathNode } from "three/webgpu";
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
  const samples = [
    undefined,
    null,
    1,
    "vec3",
    { convertTo: "ivec2" },
    { nodeType: "uint" },
    float(0.25),
  ];
  const builder = screen();
  for (const sample of samples) {
    const native =
      sample && sample.isNode
        ? shaderGetConstNodeType(shaderNodeObject(builder, 0.25), builder)
        : shaderGetConstNodeType(sample, builder);
    expect(native).toBe(getConstNodeType(sample));
  }
  expect(getConstNodeType(1)).toBeNull();
  expect(shaderGetConstNodeType("vec3")).toBe("vec3");
});

it("matches nodeObject constants and identity", () => {
  const builder = screen();
  const reference = nodeObject(0.25);
  const native = shaderNodeObject(builder, 0.25);
  expect(reference.isConstNode).toBe(true);
  expect(reference.value).toBe(0.25);
  expect(scalarConstant(builder, native)).toBe(reference.value);
  const reused = builder.constant(2);
  expect(shaderNodeObject(builder, reused)).toBe(reused);
  const refNode = float(2);
  expect(nodeObject(refNode)).toBe(refNode);
  const flags = screen();
  expect(Number(nodeObject(true).value)).toBe(
    scalarConstant(flags, shaderNodeObject(flags, true)),
  );
  expect(flags.typeOf(shaderNodeObject(flags, [0.2, 0.4]))).toBe("vec2");
  expect(flags.typeOf(shaderNodeObject(flags, 0.75, "float"))).toBe("float");
});

it("matches nodeObjectAssignable, nodeArray, and nodeObjects values", () => {
  const builder = screen();
  const reference = nodeObjectAssignable(1);
  const shared = nodeObject(1);
  expect(reference.value).toBe(shared.value);
  expect(reference).not.toBe(shared);
  expect(scalarConstant(builder, shaderNodeObjectAssignable(builder, 1))).toBe(
    reference.value,
  );
  const params = [0.25, 0.5];
  const refParams = [0.25, 0.5];
  const nativeArray = shaderNodeArray(builder, params);
  const referenceArray = nodeArray(refParams);
  expect(scalarConstant(builder, nativeArray[0])).toBe(referenceArray[0].value);
  expect(scalarConstant(builder, nativeArray[1])).toBe(referenceArray[1].value);
  const bag = { scale: 2, tint: 0.5 };
  const refBag = { scale: 2, tint: 0.5 };
  shaderNodeObjects(builder, bag);
  nodeObjects(refBag);
  expect(scalarConstant(builder, bag.scale)).toBe(refBag.scale.value);
  expect(scalarConstant(builder, bag.tint)).toBe(refBag.tint.value);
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
  const reference = nodeImmutable(MathNode, MathNode.SIN, float(0.5));
  expect(reference.method).toBe(MathNode.SIN);
  expect(reference.aNode.value).toBe(0.5);
  expect(scalarConstant(builder, nativeInput)).toBe(reference.aNode.value);
  expect(builder.typeOf(native)).toBe("float");
  let proxyInput;
  const proxy = shaderNodeProxy(builder, (graph, value) => {
    proxyInput = value;
    return graph.expression(value).cos();
  }).setParameterLength(1);
  const refProxy = nodeProxy(MathNode, MathNode.COS).setParameterLength(1);
  const refNode = refProxy(float(0.3));
  expect(proxy.assignable).toBe(false);
  expect(refNode.assignable).toBe(false);
  expect(refNode.method).toBe(MathNode.COS);
  const produced = proxy(0.3);
  expect(scalarConstant(builder, proxyInput)).toBe(refNode.aNode.value);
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
  const refWide = nodeProxy(MathNode, MathNode.POW).setParameterLength(2);
  const refWideNode = refWide(float(0.3));
  wide(0.3);
  expect(scalarConstant(builder, padded[0])).toBe(refWideNode.aNode.value);
  expect(scalarConstant(builder, padded[1])).toBe(refWideNode.bNode.value);
  const assignProxy = shaderNodeProxyAssignable(builder, (graph, value) =>
    graph.expression(value).abs(),
  );
  const refAssign = nodeProxyAssignable(MathNode, MathNode.ABS);
  const refAssignNode = refAssign(float(-2));
  expect(assignProxy.assignable).toBe(true);
  expect(refAssignNode.assignable).toBe(true);
  expect(refAssignNode.method).toBe(MathNode.ABS);
  expect(refAssignNode.aNode.value).toBe(-2);
  expect(builder.typeOf(assignProxy(-2))).toBe("float");
});

it("matches nodeProxyConstructor forwarding", () => {
  const nativeHost = { count: 1, label: "probe" };
  const refHost = { count: 1, label: "probe" };
  const proxy = shaderNodeProxyConstructor({ count: 1 }, nativeHost);
  const reference = nodeProxyConstructor({ count: 1 }, refHost);
  expect(proxy.count).toBe(reference.count);
  expect(proxy.count).toBe(nativeHost.count);
  proxy.label = "shared";
  reference.label = "shared";
  expect(nativeHost.label).toBe(refHost.label);
  expect(proxy.label).toBe(reference.label);
});

it("records addNodeElement and installs the same method chaining", () => {
  shaderAddNodeElementLog.length = 0;
  const warnings = [];
  const original = console.warn;
  console.warn = (...parts) => {
    warnings.push(parts.join(" "));
  };
  const element = addNodeElement("legacyProbe");
  console.warn = original;
  const nativeElement = shaderAddNodeElement("legacyProbe");
  expect(element).toBeUndefined();
  expect(nativeElement).toBeUndefined();
  expect(warnings.some((line) => line.includes("AddNodeElement"))).toBe(true);
  expect(shaderAddNodeElementLog).toEqual(["legacyProbe"]);
  const name = "parityScale1391";
  shaderAddMethodChaining(name, (node, amount = 1) => node.multiply(amount));
  addMethodChaining(name, (node, amount = float(1)) => node.mul(amount));
  const builder = screen();
  const scaled = builder.constant(2)[name](3);
  const reference = float(2)[name](float(3));
  expect(reference.op).toBe("*");
  expect(reference.aNode.value).toBe(2);
  expect(reference.bNode.value).toBe(3);
  builder.output.color = builder.vec4(scaled, 0, 0, 1);
  const constants = builder
    .graph()
    .nodes.filter((node) => node.kind === "constant")
    .map((node) => node.value[0]);
  expect(constants).toContain(reference.aNode.value);
  expect(constants).toContain(reference.bNode.value);
  Reflect.deleteProperty(builder.constant(0).constructor.prototype, name);
});

it("tracks the authoring stack like getCurrentStack and setCurrentStack", () => {
  const builder = screen();
  const stack = new ShaderTslStack(builder);
  const referenceStack = { isStackNode: true, id: 7 };
  expect(shaderGetCurrentStack()).toBeNull();
  expect(getCurrentStack()).toBeNull();
  shaderSetCurrentStack(stack);
  setCurrentStack(referenceStack);
  expect(shaderGetCurrentStack()).toBe(stack);
  expect(getCurrentStack()).toBe(referenceStack);
  shaderSetCurrentStack(stack);
  setCurrentStack(referenceStack);
  expect(shaderGetCurrentStack()).toBe(stack);
  expect(getCurrentStack()).toBe(referenceStack);
  shaderSetCurrentStack(null);
  setCurrentStack(null);
  expect(shaderGetCurrentStack()).toBeNull();
  expect(getCurrentStack()).toBeNull();
});

it("matches ShaderNode authoring descriptions", () => {
  const builder = screen();
  const native = shaderShaderNode((graph) => graph.constant(0.5), "float");
  const reference = ShaderNode(() => float(0.5), "float");
  expect(native.nodeType).toBe(reference.nodeType);
  expect(reference.jsFunc().value).toBe(0.5);
  expect(scalarConstant(builder, native.jsFunc(builder))).toBe(
    reference.jsFunc().value,
  );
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
  const outside = { marker: "r187-stack" };
  setCurrentStack(null);
  expect(() => If(float(1), () => {})).toThrow();
  setCurrentStack({
    If() {
      return outside;
    },
    Switch() {
      return outside;
    },
    addToStack(node) {
      return node;
    },
  });
  expect(If(float(1), () => {})).toBe(outside);
  expect(Switch(float(0))).toBe(outside);
  expect(Stack(float(0.25)).value).toBe(0.25);
  setCurrentStack(null);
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
