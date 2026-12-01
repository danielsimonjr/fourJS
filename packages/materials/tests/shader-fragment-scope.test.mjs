import { expect, it } from "vitest";
import { Node, NodeBuilder } from "three/webgpu";
import { cache, isolate } from "three/tsl";
import IsolateNode from "three/src/nodes/core/IsolateNode.js";
import NodeCache from "three/src/nodes/core/NodeCache.js";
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

  let referenceCount = 0;
  class Sample extends Node {
    build(builder) {
      const data = builder.getDataFromNode(this);
      return (data.sample ??= ++referenceCount);
    }
  }
  const builder = new NodeBuilder(null, null, null);
  const sample = new Sample("float");
  const first = isolate(sample);
  const second = new IsolateNode(sample);
  const separate = cache(sample, false);
  const nodes = [first, first, sample, second, separate, sample, separate];
  const expected = nodes.map((node) => node.build(builder));

  expect(expected).toEqual([1, 1, 2, 2, 3, 2, 3]);
  expect(values).toEqual(expected);
  expect(nativeCount).toBe(referenceCount);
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

  const reference = new NodeCache();
  const left = new NodeCache(reference);
  const key = {};
  let bindings = 0;
  const referenceScopes = [
    left,
    new NodeCache(left),
    new NodeCache(reference),
    reference,
    new NodeCache(left),
    new NodeCache(reference),
  ];
  const expected = referenceScopes.map((scope) => {
    if (scope.getData(key) === undefined)
      scope.setData(key, "texture" + String(bindings++));
    return scope.getData(key);
  });
  expect(expected).toEqual([
    "texture0",
    "texture0",
    "texture1",
    "texture2",
    "texture0",
    "texture2",
  ]);
  expect(expressions.map(({ nodeId }) => built.nodes[nodeId].name)).toEqual(
    expected,
  );
  expect(built.nodes.filter((node) => node.kind === "texture")).toHaveLength(
    bindings,
  );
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
