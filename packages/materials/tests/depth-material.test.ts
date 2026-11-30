import { expect, it } from "vitest";
import {
  createDepthMaterial,
  ShaderGraphBuilder,
  ShaderFunction,
  type MaterialTexture,
} from "../src/index.js";

it("uses framebuffer depth for every packing and binds per-vertex displacement only when authored", () => {
  const depth = createDepthMaterial();
  expect(depth.graph.nodes.some((n) => n.kind === "fragmentDepth")).toBe(true);
  expect(depth.graph.positionOffset).toBeUndefined();
  const displacementMap = {} as MaterialTexture;
  for (const packing of ["rg", "rgb", "rgba"] as const) {
    const m = createDepthMaterial({
      packing,
      displacementMap,
      displacementMapTransform: { texCoord: 1 },
    });
    expect(m.reflection.attributes).toContain("uv1");
    expect(m.getTexture("displacementMap")).toBe(displacementMap);
  }
});
it("validates fragment depth stage and preserves the operation in graph functions", () => {
  const g = new ShaderGraphBuilder("surface");
  const depth = g.fragmentDepth();
  g.output.color = g.vec4(depth, 0, 0, 1);
  const fn = new ShaderFunction({
    name: "readDepth",
    graph: g.graph(),
    parameters: [],
    result: depth.nodeId,
  });
  const other = new ShaderGraphBuilder("surface");
  other.output.color = other.vec4(fn.call(other), 0, 0, 1);
  expect(other.graph().nodes).toEqual(g.graph().nodes);
  g.output.positionOffset = g.vec3(depth, 0, 0);
  expect(() => g.graph()).toThrow(/fragment-stage/);
  const screen = new ShaderGraphBuilder("screen");
  screen.output.color = screen.vec4(screen.fragmentDepth(), 0, 0, 1);
  expect(() => screen.graph()).toThrow(/surface graph/);
});

it("keeps sampled coverage independent of packed color and verifies its source node", () => {
  const map = {} as MaterialTexture,
    alphaMap = {} as MaterialTexture;
  const ignored = createDepthMaterial({ map, alphaMap });
  expect(ignored.reflection.textures).toHaveLength(0);
  for (const options of [
    { map, alphaCutoff: 0.6 },
    { alphaMap, alphaHash: true },
    { map, alphaMap, alphaCutoff: 0.5, alphaHash: true },
    { alphaHash: true },
  ]) {
    const m = createDepthMaterial({
      ...options,
      packing: "rgba",
      alphaMapTransform: { texCoord: 1 },
    });
    expect(m.graph.alphaDiscard?.source).toBeDefined();
    if (options.alphaMap) expect(m.reflection.attributes).toContain("uv1");
  }
  const graph = new ShaderGraphBuilder("surface");
  graph.output.color = graph.constant([0, 1, 0, 1]);
  for (const source of [-1, 0, 0.5, 5]) {
    graph.alphaDiscard = { cutoff: 0.5, source };
    expect(() => graph.graph()).toThrow(/alpha discard source/);
  }
  graph.alphaDiscard = { opaque: true, source: graph.constant(0.5).nodeId };
  expect(() => graph.graph()).toThrow(/active cutoff/);
});
