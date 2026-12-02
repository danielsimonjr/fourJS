import { expect, it } from "vitest";
import {
  ShaderGraphBuilder,
  shaderBasicPointShadowFilter,
  shaderBasicShadowFilter,
  shaderVSMShadowFilter,
  type ShaderExpression,
  type ShaderGraph,
} from "../src/index.js";

type Filter = ReturnType<typeof shaderBasicShadowFilter>;
type Node = ShaderGraph["nodes"][number];

/** Assigns the filter to the graph's colour output and returns the graph. */
function build(b: ShaderGraphBuilder, filter: Filter): ShaderGraph {
  b.output.color = b.vec4(filter, 0.5, 0.25, 1);
  return b.graph();
}

/** Every node id reachable from `root`, in `graph.nodes` order. */
function reachableIds(graph: ShaderGraph, root: number): number[] {
  const seen = new Set<number>();
  const stack = [root];
  while (stack.length) {
    const id = stack.pop();
    if (id === undefined) break;
    const node = graph.nodes[id];
    if (node === undefined || seen.has(id)) continue;
    seen.add(id);
    const record = node as Record<string, unknown>;
    for (const key of ["source", "uv", "left", "right"]) {
      const target = record[key];
      if (typeof target === "number") stack.push(target);
    }
    for (const key of ["parts", "inputs"] as const) {
      const list = record[key];
      if (Array.isArray(list))
        for (const target of list)
          if (typeof target === "number") stack.push(target);
    }
  }
  return [...seen].sort((a, b) => a - b);
}

/** The reachable nodes as objects, for structural assertions. */
function reachable(graph: ShaderGraph, root: number): Node[] {
  return reachableIds(graph, root).map((id) => graph.nodes[id]);
}

/** The one node of `kind` reachable from `root`. */
function only<N extends Node["kind"]>(
  graph: ShaderGraph,
  root: number,
  kind: N,
): Extract<Node, { kind: N }> {
  const matches = reachable(graph, root).filter(
    (node) => node.kind === kind,
  ) as Extract<Node, { kind: N }>[];
  expect(matches, `exactly one ${kind} node`).toHaveLength(1);
  return matches[0];
}

it("binds the array layer operand by node identity, not a constant", () => {
  // The shipped layer test only compares whole graphs for inequality, so a
  // builder that replaced the layer with any constant would still pass it.
  for (const buildLayer of [
    (b: ShaderGraphBuilder, coord: ShaderExpression, layer: ShaderExpression) =>
      shaderBasicShadowFilter(b, "shadowMap", coord, { depthLayer: layer }),
    (b: ShaderGraphBuilder, coord: ShaderExpression, layer: ShaderExpression) =>
      shaderVSMShadowFilter(b, "vsmMoments", coord, { depthLayer: layer }),
  ]) {
    const b = new ShaderGraphBuilder("surface");
    const coord = b.uniform("shadowCoord", "vec3");
    const layer = b.uniform("layer", "float");
    const graph = build(b, buildLayer(b, coord, layer));
    const root = graph.color;

    const texture = only(graph, root, "texture");
    expect(texture).toMatchObject({ dimension: "array" });
    const layerNode = graph.nodes.findIndex(
      (node) =>
        node.kind === "uniform" && (node as { name?: string }).name === "layer",
    );
    expect(layerNode).toBeGreaterThanOrEqual(0);
    // The array uv must be composed from the shadow coordinate and the layer
    // operand — reached from the texture's uv chain, so an unused uniform fails.
    expect(reachableIds(graph, texture.uv)).toContain(layerNode);
    expect(
      reachable(graph, texture.uv).some((node) => node.kind === "compose"),
      "the array uv is a vec3 compose",
    ).toBe(true);
    // The layer must not be a baked constant anywhere in the uv chain.
    expect(
      reachableIds(graph, texture.uv).filter(
        (id) => graph.nodes[id].kind === "constant",
      ),
      "the layer is not a constant stand-in",
    ).toEqual([]);
  }
});

it("compares a reversed planar map as reference >= texel, exactly", () => {
  // The shipped reversed test only asserts the graph differs from the forward
  // one, which any edit satisfies. Pin the operand order instead of comparing
  // whole graphs (node order depends on which operand the caller builds first).
  const b = new ShaderGraphBuilder("screen");
  const coord = b.uniform("shadowCoord", "vec3");
  const graph = build(
    b,
    shaderBasicShadowFilter(b, "shadowMap", coord, { reversedDepth: true }),
  );
  const compare = only(graph, graph.color, "binary");
  expect(compare).toMatchObject({ op: ">=" });

  const left = reachable(graph, compare.left);
  const right = reachable(graph, compare.right);
  // r187's reversed predicate is `reference.compare(texel)`, so the left
  // operand resolves through the shadow coordinate to its z lane and the right
  // through the depth map to its stored lane.
  expect(
    left.some((node) => node.kind === "swizzle" && node.pattern === "z"),
    "reversed compare puts shadowCoord.z on the left",
  ).toBe(true);
  expect(
    right.some((node) => node.kind === "texture"),
    "reversed compare puts the stored texel on the right",
  ).toBe(true);
  expect(
    left.some((node) => node.kind === "texture"),
    "the reference operand reads no texture",
  ).toBe(false);
});

it("steps the VSM hard shadow as step(shadowCoord.z, mean)", () => {
  // r187 writes `step(shadowCoord.z, mean)`: the edge is the reference and the
  // value is the mean. Pin that operand order, which a half-lit fixture row
  // cannot distinguish from the reverse.
  const b = new ShaderGraphBuilder("screen");
  const coord = b.uniform("shadowCoord", "vec3");
  const graph = build(b, shaderVSMShadowFilter(b, "vsmMoments", coord));
  const root = graph.color;

  const steps = reachable(graph, root).filter(
    (node): node is Extract<Node, { kind: "binary" }> =>
      node.kind === "binary" && node.op === "step",
  );
  expect(steps, "one hard-shadow step").toHaveLength(1);
  const step = steps[0];
  const left = reachable(graph, step.left);
  const right = reachable(graph, step.right);
  expect(
    left.some((node) => node.kind === "swizzle" && node.pattern === "z"),
    "the step edge is shadowCoord.z",
  ).toBe(true);
  expect(
    left.some((node) => node.kind === "texture"),
    "the step edge is not the mean",
  ).toBe(false);
  expect(
    right.some((node) => node.kind === "texture"),
    "the step value resolves through the moments map",
  ).toBe(true);
});

it("squares the second moment rather than subtracting the mean squared", () => {
  // r187's variance is `max(1e-7, m2 * m2)`. The textbook `m2 - mean^2` agrees
  // at the fixture's (0.5, 0.5) moments, so name the squared self-multiply in
  // the graph and refuse any moment-lane subtraction.
  const b = new ShaderGraphBuilder("screen");
  const coord = b.uniform("shadowCoord", "vec3");
  const graph = build(b, shaderVSMShadowFilter(b, "vsmMoments", coord));
  const root = graph.color;
  const chain = reachable(graph, root);

  const moments = only(graph, root, "texture");
  const momentSwizzles = reachableIds(graph, root).filter((id) => {
    const node = graph.nodes[id];
    return (
      node.kind === "swizzle" &&
      node.source === graph.nodes.indexOf(moments) &&
      node.pattern === "xy"
    );
  });
  expect(momentSwizzles, "the moments .rg swizzle exists").toHaveLength(1);

  const greenIds = reachableIds(graph, root).filter((id) => {
    const node = graph.nodes[id];
    return node.kind === "swizzle" && node.pattern === "y";
  });
  expect(greenIds, "the green second-moment lane is read").toHaveLength(1);
  const greenId = greenIds[0];

  const squares = chain.filter(
    (node): node is Extract<Node, { kind: "binary" }> =>
      node.kind === "binary" &&
      node.op === "multiply" &&
      node.left === greenId &&
      node.right === greenId,
  );
  expect(squares, "variance is the second moment squared").toHaveLength(1);

  // No subtract may combine two moment lanes: that would be `m2 − mean²`.
  for (const node of chain.filter(
    (candidate): candidate is Extract<Node, { kind: "binary" }> =>
      candidate.kind === "binary" && candidate.op === "subtract",
  )) {
    const lanes = (id: number) =>
      reachableIds(graph, id).filter((reachable) => {
        const candidate = graph.nodes[reachable];
        return (
          candidate.kind === "swizzle" &&
          (candidate.pattern === "x" || candidate.pattern === "y") &&
          reachableIds(graph, root).includes(reachable)
        );
      }).length;
    expect(
      lanes(node.left) > 0 && lanes(node.right) > 0,
      "no mean-squared subtraction in the variance",
    ).toBe(false);
  }
});

it("keeps the point compare on dp, not the direction's z", () => {
  // A swapped bd3D/dp fails the shader type check, but a builder that
  // substituted the direction's z would type-check and pass a constant cube.
  const b = new ShaderGraphBuilder("surface");
  const direction = b.uniform("bd3D", "vec3");
  const dp = b.uniform("dp", "float");
  const graph = build(
    b,
    shaderBasicPointShadowFilter(b, "shadowCube", direction, dp),
  );
  const compare = only(graph, graph.color, "binary");
  expect(compare).toMatchObject({ op: ">=" });

  const right = reachable(graph, compare.right);
  expect(
    right.some(
      (node) =>
        node.kind === "uniform" && (node as { name?: string }).name === "dp",
    ),
    "the compare's reference is the dp uniform",
  ).toBe(true);
  const left = reachable(graph, compare.left);
  expect(
    left.some((node) => node.kind === "texture"),
    "the compare's stored value is the cube texel",
  ).toBe(true);
});

it("samples the point cube along bd3D", () => {
  const b = new ShaderGraphBuilder("surface");
  const direction = b.uniform("bd3D", "vec3");
  const dp = b.uniform("dp", "float");
  const graph = build(
    b,
    shaderBasicPointShadowFilter(b, "shadowCube", direction, dp),
  );
  const texture = only(graph, graph.color, "texture");
  expect(texture.dimension).toBe("cube");
  const directionNode = graph.nodes.findIndex(
    (node) =>
      node.kind === "uniform" && (node as { name?: string }).name === "bd3D",
  );
  expect(directionNode).toBeGreaterThanOrEqual(0);
  expect(reachableIds(graph, texture.uv)).toContain(directionNode);
});

it("samples a 2D shadow map at the shadow coordinate's xy, in that order", () => {
  // The browser fixture samples one symmetric centre texel of a uniform map, so
  // a transposed or swapped uv reads the same texel there. Pin the operand
  // identity and component order here instead.
  for (const buildFilter of [
    (b: ShaderGraphBuilder, coord: ShaderExpression) =>
      shaderBasicShadowFilter(b, "shadowMap", coord),
    (b: ShaderGraphBuilder, coord: ShaderExpression) =>
      shaderVSMShadowFilter(b, "vsmMoments", coord),
  ]) {
    const b = new ShaderGraphBuilder("surface");
    const coord = b.uniform("shadowCoord", "vec3");
    const graph = build(b, buildFilter(b, coord));
    const texture = only(graph, graph.color, "texture");
    expect(texture.dimension).toBeUndefined();
    // The uv resolves to one swizzle of the shadow coord uniform, pattern "xy",
    // with no compose or transpose in between.
    const uvChain = reachable(graph, texture.uv);
    const swizzles = uvChain.filter((node) => node.kind === "swizzle");
    expect(swizzles, "the uv holds one swizzle").toHaveLength(1);
    expect(swizzles[0]).toMatchObject({
      kind: "swizzle",
      source: 0,
      pattern: "xy",
    });
    expect(
      uvChain.some((node) => node.kind === "compose"),
      "no vec3 compose over a plain 2D sampler",
    ).toBe(false);
    expect(
      uvChain.filter((node) => node.kind === "constant"),
      "the plain uv holds no constant",
    ).toEqual([]);
  }
});

it("omits the array branch when no layer is supplied", () => {
  for (const buildFilter of [
    (b: ShaderGraphBuilder, coord: ShaderExpression) =>
      shaderBasicShadowFilter(b, "shadowMap", coord),
    (b: ShaderGraphBuilder, coord: ShaderExpression) =>
      shaderVSMShadowFilter(b, "vsmMoments", coord),
  ]) {
    const b = new ShaderGraphBuilder("surface");
    const coord = b.uniform("shadowCoord", "vec3");
    const graph = build(b, buildFilter(b, coord));
    const texture = only(graph, graph.color, "texture");
    expect(texture.dimension).toBeUndefined();
    // A plain 2D sample reads the shadow coordinate's xy directly, never a
    // vec3 compose over a layer.
    expect(
      reachable(graph, texture.uv).some((node) => node.kind === "compose"),
      "no vec3 uv compose for a plain 2D sampler",
    ).toBe(false);
    expect(
      reachableIds(graph, texture.uv).filter(
        (id) => graph.nodes[id].kind === "constant",
      ),
      "the plain uv holds no constant",
    ).toEqual([]);
  }
});
