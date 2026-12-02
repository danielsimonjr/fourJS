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
import { ShaderGraphBuilder, ShaderExpression } from "../src/index.js";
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

function screen(): ShaderGraphBuilder {
  return new ShaderGraphBuilder("screen");
}

it("matches getConstNodeType on literals and host values", () => {
  expect(getConstNodeType(null)).toBeNull();
  expect(shaderGetConstNodeType(null)).toBeNull();
  expect(getConstNodeType("vec3")).toBe("vec3");
  expect(shaderGetConstNodeType("vec3")).toBe("vec3");
  const b = screen();
  const live = shaderNodeObject(b, 0.25);
  expect(getConstNodeType(float(0.25))).toBe("float");
  expect(shaderGetConstNodeType(live, b)).toBe("float");
});

it("matches nodeObject, nodeObjectAssignable, nodeArray, and nodeObjects", () => {
  const b = screen();
  expect(b.typeOf(shaderNodeObject(b, 0.5))).toBe(b.typeOf(b.constant(0.5)));
  const refNode = nodeObject(0.5);
  expect(refNode.isConstNode).toBe(true);
  expect((refNode as { value: number }).value).toBe(0.5);
  const assignable = shaderNodeObjectAssignable(b, 1);
  const refAssignable = nodeObjectAssignable(1);
  expect(b.typeOf(assignable)).toBe(b.typeOf(shaderNodeObject(b, 1)));
  expect(refAssignable.isConstNode).toBe(true);
  const params: ShaderOperandish[] = [0.25, b.constant(0.5)];
  const refParams = [0.25, float(0.5)];
  shaderNodeArray(b, params);
  nodeArray(refParams);
  expect(params[0]).toBeInstanceOf(ShaderExpression);
  const bag = { scale: 2, tint: b.constant(0.5) };
  const refBag = { scale: 2, tint: float(0.5) };
  shaderNodeObjects(b, bag);
  nodeObjects(refBag);
  expect(bag.scale).toBeInstanceOf(ShaderExpression);
});

type ShaderOperandish = number | ShaderExpression;

it("matches nodeImmutable and nodeProxy factories", () => {
  const b = screen();
  const angle = b.uniform("angle", "float");
  const native = shaderNodeImmutable(
    b,
    (builder, value) => builder.expression(value).sin(),
    angle,
  );
  const reference = nodeImmutable(MathNode, MathNode.SIN, float(0));
  reference.aNode = float(1);
  expect(b.typeOf(native)).toBe("float");
  expect(reference.method).toBe(MathNode.SIN);
  const proxy = shaderNodeProxy(b, (builder, value) =>
    builder.expression(value).cos(),
  ).setParameterLength(1);
  const refProxy = (
    nodeProxy(MathNode, MathNode.COS) as {
      setParameterLength: (
        min: number,
        max?: number,
      ) => {
        (value: ReturnType<typeof float>): { method: number };
      };
    }
  ).setParameterLength(1);
  expect(b.typeOf(proxy(angle))).toBe("float");
  expect(refProxy(float(0)).method).toBe(MathNode.COS);
  const assignProxy = shaderNodeProxyAssignable(b, (builder, value) =>
    builder.expression(value).abs(),
  );
  const refAssign = nodeProxyAssignable(MathNode, MathNode.ABS);
  expect(b.typeOf(assignProxy(-2))).toBe("float");
  expect(refAssign(float(-2)).method).toBe(MathNode.ABS);
});

it("matches nodeProxyConstructor forwarding", () => {
  const nativeHost = { count: 1, label: "probe" };
  const refHost = { count: 1, label: "probe" };
  const proxy = shaderNodeProxyConstructor({ count: 1 }, nativeHost);
  const reference = (
    nodeProxyConstructor as (
      host: { count: number },
      target: { count: number; label: string },
    ) => { count: number; label: string }
  )({ count: 1 }, refHost);
  expect(proxy.count).toBe(reference.count);
  proxy.label = "native";
  expect(nativeHost.label).toBe("native");
  reference.label = "reference";
  expect(refHost.label).toBe("reference");
});

it("records addNodeElement and installs method chaining", () => {
  shaderAddNodeElementLog.length = 0;
  addNodeElement("legacy");
  shaderAddNodeElement("legacy");
  expect(shaderAddNodeElementLog).toEqual(["legacy"]);
  shaderAddMethodChaining("parityScale", (node, amount = 1) =>
    node.multiply(amount),
  );
  addMethodChaining(
    "parityScale",
    (
      node: { mul: (value: ReturnType<typeof float>) => unknown },
      amount = float(1),
    ) => node.mul(amount),
  );
  const b = screen();
  const scaled = (
    b.constant(2) as ShaderExpression & {
      parityScale(n: number): ShaderExpression;
    }
  ).parityScale(3);
  expect(b.typeOf(scaled)).toBe("float");
  Reflect.deleteProperty(ShaderExpression.prototype, "parityScale");
});

it("tracks the authoring stack like getCurrentStack and setCurrentStack", () => {
  const b = screen();
  const stack = new ShaderTslStack(b);
  expect(shaderGetCurrentStack()).toBeNull();
  expect(getCurrentStack()).toBeNull();
  shaderSetCurrentStack(stack);
  setCurrentStack({ isStackNode: true } as ReturnType<typeof getCurrentStack>);
  expect(shaderGetCurrentStack()).toBe(stack);
  shaderSetCurrentStack(null);
  setCurrentStack(null);
  expect(shaderGetCurrentStack()).toBeNull();
});

it("matches ShaderNode authoring descriptions", () => {
  const b = screen();
  const native = shaderShaderNode((builder) => builder.constant(0.5), "float");
  const reference = (
    ShaderNode as unknown as (
      fn: () => ReturnType<typeof float>,
      type: string,
    ) => { nodeType: string }
  )(() => float(0.5), "float");
  expect(native.nodeType).toBe("float");
  expect(reference.nodeType).toBe("float");
  expect(b.typeOf(b.expression(native.jsFunc(b)))).toBe("float");
});

it("lowers If, Switch, and Stack through shaderFn", () => {
  const b = screen();
  const key = b.uniform("key", "float");
  const color = shaderFn(b, () => {
    const acc = b.variable([0, 0, 0]);
    shaderIf(key.compare(">", 0.5), () => {
      acc.assign([1, 0, 0]);
    });
    shaderStack(acc.value);
    const picked = shaderSwitch(key)
      .case(0.5, () => [0, 1, 0])
      .case(1.5, 2.5, () => [0, 0, 1])
      .defaultValue(() => acc.value);
    return b.vec4(picked, 1);
  });
  expect(b.typeOf(color)).toBe("vec4");
  b.output.color = color;
  expect(() => shaderIf(b.constant(1), () => {})).toThrow(/No stack/);
  expect(() => shaderSwitch(b.constant(0))).toThrow(/No stack/);
  expect(() => shaderStack(b.constant(0))).toThrow(/No stack/);
  expect(
    shaderIfElseColor(b, key, [1, 0, 0], [0, 0, 1]).nodeId,
  ).toBeGreaterThan(-1);
  expect(Switch).toBeTypeOf("function");
  expect(Stack).toBeTypeOf("function");
  expect(If).toBeTypeOf("function");
});

it("covers proxy arity padding, if/else helpers, and validation branches", () => {
  const b = screen();
  expect(shaderGetConstNodeType(shaderNodeObject(b, true), b)).toBe("float");
  expect(() => shaderGetConstNodeType(shaderNodeObject(b, 1))).toThrow(
    /builder/,
  );
  const padded = shaderNodeProxy(
    b,
    (_builder, value) => _builder.expression(value).abs(),
    { minParams: 2, maxParams: 2 },
  ).setParameterLength(2)(1);
  expect(b.typeOf(padded)).toBe("float");
  const clipped = shaderNodeProxy(b, (_builder, value) =>
    _builder.expression(value).negate(),
  ).setParameterLength(1, 1)(1, 2, 3);
  expect(b.typeOf(clipped)).toBe("float");
  expect(() =>
    shaderAddMethodChaining(
      "badArity",
      null as unknown as (node: ShaderExpression) => ShaderExpression,
    ),
  ).toThrow(/function/);
  shaderAddMethodChaining("dupChain", (node) => node.add(1));
  shaderAddMethodChaining("dupChain", (node) => node.add(2));
  const merged = shaderFn(b, (stack) => {
    const branch = stack.ifBranch(b.uniform("flag", "float"), () => {});
    branch.elseBranch(() => {});
    return branch.mergeChoose([1, 0, 0], [0, 0, 1]);
  });
  b.output.color = b.vec4(merged, 1);
  const stack = new ShaderTslStack(b);
  shaderSetCurrentStack(stack);
  shaderSetCurrentStack(stack);
  shaderSetCurrentStack(null);
});
