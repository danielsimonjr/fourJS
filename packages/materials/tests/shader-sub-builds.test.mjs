import { expect, it } from "vitest";
import { Node, NodeBuilder, SubBuildNode } from "three/webgpu";
import { subBuild } from "three/tsl";
import { ShaderGraphBuilder } from "../src/node-material-builder.js";
import { ShaderSubBuilds } from "../src/shader-sub-builds.js";

it("matches r187 named sub-builds, including nested layers and the default", () => {
  const builder = new ShaderGraphBuilder();
  const builds = new ShaderSubBuilds(builder);
  const layers = ["surface", "normal"];
  const calls = [];
  const weight = (layer) =>
    layer === "normal" ? 3 : layer === "surface" ? 2 : 1;
  const sample = builds.fragment(layers, (layer) => {
    calls.push(layer);
    return builder.constant(weight(layer));
  });
  const evaluate = (path) =>
    path.reduceRight(
      (inner, name) => () => builds.withLayer(name, inner),
      sample,
    )();
  const paths = [
    [],
    ["unrelated"],
    ["surface"],
    ["normal"],
    ["surface", "normal"],
    ["normal", "surface"],
    ["normal", "normal"],
    [],
  ];
  const values = paths.map(evaluate);
  builder.output.color = builder.vec4(values[0], values[2], values[3], 1);
  const graph = builder.graph();

  const reference = new NodeBuilder(null, null, null);
  class Sample extends Node {
    build(current) {
      return weight(current.getClosestSubBuild(layers));
    }
  }
  const leaf = new Sample("float");
  const expected = paths.map((path) =>
    path
      .reduceRight(
        (inner, name, i) =>
          i % 2 === 0 ? subBuild(inner, name) : new SubBuildNode(inner, name),
        leaf,
      )
      .build(reference),
  );
  expect(expected).toEqual([1, 1, 2, 3, 3, 3, 3, 1]);
  expect(values.map((value) => graph.nodes[value.nodeId].value[0])).toEqual(
    expected,
  );
  expect(values[0]).toBe(values[1]);
  expect(values[3]).toBe(values[5]);
  expect(calls).toEqual([undefined, "surface", "normal"]);
});

it("restores enclosing layers and allows failed variants to be rebuilt", () => {
  const builder = new ShaderGraphBuilder();
  const builds = new ShaderSubBuilds(builder);
  const layers = ["outer", "inner"];
  let fail = true;
  const names = [];
  const sample = builds.fragment(layers, (layer) => {
    names.push(layer);
    if (fail) throw new Error("temporary failure");
    return builder.constant(1);
  });
  builds.withLayer("outer", () => {
    expect(() => builds.withLayer("inner", sample)).toThrow(
      "temporary failure",
    );
    fail = false;
    const outer = sample();
    expect(sample()).toBe(outer);
    expect(builds.withLayer("inner", sample)).not.toBe(outer);
  });
  sample();
  expect(names).toEqual(["inner", "outer", "inner", undefined]);
  const recursive = builds.fragment(layers, () => recursive());
  expect(recursive).toThrow("Recursive construction");
  const foreign = new ShaderGraphBuilder();
  const invalid = builds.fragment(layers, () => foreign.constant(1));
  expect(invalid).toThrow();
  expect(() => builds.withLayer("", sample)).toThrow("layer name");
});
