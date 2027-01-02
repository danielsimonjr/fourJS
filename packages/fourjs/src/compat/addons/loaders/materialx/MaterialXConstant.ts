import { ShaderGraphBuilder } from "@fourjs/materials";
import type { TslNode } from "../../../tsl.js";

const unary = new Map<string, (v: number) => number>([
  ["abs", Math.abs],
  ["ceil", Math.ceil],
  ["floor", Math.floor],
  ["fract", (v) => v - Math.floor(v)],
  ["sqrt", Math.sqrt],
  ["sin", Math.sin],
  ["cos", Math.cos],
  ["tan", Math.tan],
  ["exp", Math.exp],
  ["log", Math.log],
  ["negate", (v) => -v],
]);

const binary = new Map<string, (a: number, b: number) => number>([
  ["add", (a, b) => a + b],
  ["subtract", (a, b) => a - b],
  ["multiply", (a, b) => a * b],
  ["divide", (a, b) => a / b],
  ["min", Math.min],
  ["max", Math.max],
  ["pow", Math.pow],
  ["mod", (a, b) => a - b * Math.floor(a / b)],
  ["<", (a, b) => Number(a < b)],
  [">", (a, b) => Number(a > b)],
  ["<=", (a, b) => Number(a <= b)],
  [">=", (a, b) => Number(a >= b)],
  ["==", (a, b) => Number(a === b)],
  ["!=", (a, b) => Number(a !== b)],
]);

/** Compiles a deferred MaterialX node to the native shader representation. */
export function materialXExpression(node: TslNode) {
  const builder = new ShaderGraphBuilder();
  const expression = node.build(builder);
  builder.output.color = builder.vec4(0, 0, 0, 1);
  return { graph: builder.graph(), output: expression.nodeId };
}

/** Folds supported constant shader expressions before mapping renderer properties. */
export function materialXConstant(node: TslNode): number[] | undefined {
  const { graph, output } = materialXExpression(node);
  const values: (number[] | undefined)[] = [];
  for (const expression of graph.nodes) {
    let value: number[] | undefined;
    if (expression.kind === "constant") value = [...expression.value];
    else if (expression.kind === "compose") {
      const parts = expression.parts.map((id) => values[id]);
      if (parts.every((part) => part !== undefined)) value = parts.flat();
    } else if (expression.kind === "swizzle") {
      const source = values[expression.source];
      if (source)
        value = Array.from(
          expression.pattern,
          (component) => source["xyzw".indexOf(component)],
        );
    } else if (expression.kind === "unary") {
      const op = unary.get(expression.op);
      const source = values[expression.source];
      if (op && source) value = source.map(op);
    } else if (expression.kind === "binary") {
      const left = values[expression.left];
      const right = values[expression.right];
      const op = binary.get(expression.op);
      if (left && right && op) {
        value = Array.from(
          { length: Math.max(left.length, right.length) },
          (_, i) => op(left[i % left.length], right[i % right.length]),
        );
      }
    } else if (expression.kind === "mix") {
      const a = values[expression.a];
      const b = values[expression.b];
      const t = values[expression.t];
      if (a && b && t)
        // A scalar end or weight applies to every component.
        value = Array.from({ length: Math.max(a.length, b.length) }, (_, i) => {
          const from = a[i % a.length];
          return from + (b[i % b.length] - from) * t[i % t.length];
        });
    } else if (expression.kind === "ternary" && expression.op === "choose") {
      const [condition, yes, no] = expression.inputs;
      const test = values[condition];
      if (test) value = values[test[0] ? yes : no];
    }
    values.push(value?.every(Number.isFinite) ? value : undefined);
  }
  return values[output];
}
