import { expect, it } from "vitest";
import { ShaderFragmentScope } from "../src/shader-fragment-scope.js";
import { ShaderGraphBuilder } from "../src/node-material-builder.js";

it("matches r187 isolate wrappers for cached graph values and fresh constructions", () => {
  const graph = new ShaderGraphBuilder();
  const scope = new ShaderFragmentScope(graph);
  let nativeCount = 0;
  const fragment = ({ builder }) => builder.constant(++nativeCount);
  const early = scope.isolate();
  const late = scope.isolate();
  const detached = scope.isolate(false);
  const native = [early, early, scope, late, detached, scope, detached].map(
    (s) => s.resolve(fragment),
  );
  graph.output.color = graph.vec4(native[0], native[2], native[4], 1);
  const built = graph.graph();
  const values = native.map(
    (expression) => built.nodes[expression.nodeId].value[0],
  );

  // Values from the matching isolate(), IsolateNode and cache() calls in r187
  expect(values).toEqual([1, 1, 2, 2, 3, 2, 3]);
  expect(nativeCount).toBe(3);
  expect(built.nodes[built.color].parts.slice(0, 3)).toEqual([
    native[0].nodeId,
    native[2].nodeId,
    native[4].nodeId,
  ]);
});

it("inherits graph fragments through multiple cache layers without leaking bindings to siblings", () => {
  const graph = new ShaderGraphBuilder();
  const root = new ShaderFragmentScope(graph);
  const child = root.isolate();
  const grandchild = child.isolate();
  const sibling = root.isolate();
  const source = ({ builder }) => builder.texture({ dimension: "2d" });
  const scopes = [child, grandchild, sibling, root, grandchild, root.isolate()];
  const expressions = scopes.map((scope) => scope.resolve(source));
  graph.output.color = expressions[0].add(expressions[2]).add(expressions[3]);
  const built = graph.graph();

  // Bindings from the same NodeCache tree in r187
  expect(expressions.map(({ nodeId }) => built.nodes[nodeId].name)).toEqual([
    "texture0",
    "texture0",
    "texture1",
    "texture2",
    "texture0",
    "texture2",
  ]);
  expect(built.nodes.filter((node) => node.kind === "texture")).toHaveLength(3);
});

it("composes factories per builder and recovers after cycles and rejected expressions", () => {
  const a = new ShaderGraphBuilder();
  const b = new ShaderGraphBuilder();
  const firstScope = new ShaderFragmentScope(a);
  const secondScope = new ShaderFragmentScope(b);
  const constant = ({ builder }) => builder.constant(2);
  const twice = (scope) => scope.resolve(constant).multiply(2);
  const first = firstScope.resolve(twice);
  expect(firstScope.resolve(twice)).toBe(first);
  expect(secondScope.resolve(twice).ownedBy(b)).toBe(true);
  const invalid = () => first;
  expect(() => secondScope.resolve(invalid)).toThrow(/different builder/);

  let recurse = true;
  const retry = (scope) =>
    recurse ? scope.isolate(false).resolve(retry) : scope.resolve(constant);
  expect(() => firstScope.resolve(retry)).toThrow(/Recursive shader fragment/);
  recurse = false;
  expect(firstScope.resolve(retry)).toBe(firstScope.resolve(constant));
});
