import { expect, it } from "vitest";
import {
  ShaderGraphBuilder,
  shaderPcfShadowFilter,
  shaderPointShadowFilter,
  type ShaderExpression,
  type ShaderGraph,
  type ShaderOperand,
} from "../src/index.js";

type Node = ShaderGraph["nodes"][number];

/** Assigns the filter to the graph's colour output and returns the graph. */
function build(b: ShaderGraphBuilder, filter: ShaderExpression): ShaderGraph {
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
    for (const key of ["source", "uv", "left", "right", "a", "b", "t"]) {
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

/** The float constants a graph reaches, by value. */
function floatConstants(graph: ShaderGraph): number[] {
  return reachable(graph, graph.color).flatMap((node) =>
    node.kind === "constant" && node.type === "float" ? [node.value[0]] : [],
  );
}

/** True when `graph` reaches a float constant carrying `value`. */
function hasConstant(graph: ShaderGraph, value: number): boolean {
  return floatConstants(graph).includes(value);
}

/** The `constant` node a binary node multiplies by, when it has one. */
function constantRight(
  graph: ShaderGraph,
  node: Node,
): Extract<Node, { kind: "constant" }> | undefined {
  if (node.kind !== "binary") return undefined;
  const right: Node | undefined = graph.nodes[node.right];
  return right?.kind === "constant" ? right : undefined;
}

it("sums five taps and scales the mean by exactly one fifth", () => {
  const b = new ShaderGraphBuilder("screen");
  const graph = build(
    b,
    shaderPcfShadowFilter(b, {
      depthTexture: "shadowMap",
      shadowCoord: b.uniform("shadowCoord", "vec3"),
      radius: 2,
      mapSize: 4,
    }),
  );
  // Five texture reads, not four and not six: dropping a tap changes the mean
  // and would also change this count.
  const textures = reachable(graph, graph.color).filter(
    (node) => node.kind === "texture",
  );
  expect(textures).toHaveLength(5);
  // The mean is `sum * 0.2`, r187's `mul(1 / 5)`, and not a division.
  const scaling = reachableIds(graph, graph.color)
    .map((id) => graph.nodes[id])
    .filter((node) => {
      if (node.kind !== "binary" || node.op !== "multiply") return false;
      const right = constantRight(graph, node);
      return right?.type === "float" && right.value[0] === 0.2;
    });
  expect(scaling).toHaveLength(1);
});

it("divides the radius by the map size", () => {
  const graphFor = (radius: number, mapSize: number) => {
    const b = new ShaderGraphBuilder("screen");
    build(
      b,
      shaderPcfShadowFilter(b, {
        depthTexture: "shadowMap",
        shadowCoord: b.uniform("shadowCoord", "vec3"),
        radius,
        mapSize,
      }),
    );
    return b.graph();
  };
  // The map size enters as a divisor, so changing it alone moves the taps; a
  // helper that ignored the shadow's `mapSize` and used its own would not.
  expect(graphFor(2, 4)).not.toEqual(graphFor(2, 8));
  const graph = graphFor(2, 4);
  const divide = reachable(graph, graph.color).find(
    (node) => node.kind === "binary" && node.op === "divide",
  );
  const divisor =
    divide?.kind === "binary" ? graph.nodes[divide.right] : undefined;
  expect(divisor?.kind === "constant" ? [...divisor.value] : []).toContain(4);
});

it("scales the disk per axis when the map size is a vector", () => {
  // r187's planar texel size is `vec2(1) / mapSize` — a vec2 — so a
  // non-square `LightShadow.mapSize` steps the x offsets by `radius /
  // mapSize.x` texels and the y offsets by `radius / mapSize.y`. The helper
  // must scale the same way when the map size operand is a vec2; a scalar
  // map size cannot express that kernel.
  const graphFor = (
    mapSize: (b: ShaderGraphBuilder) => ShaderOperand | number,
  ) => {
    const b = new ShaderGraphBuilder("screen");
    build(
      b,
      shaderPcfShadowFilter(b, {
        depthTexture: "shadowMap",
        shadowCoord: b.uniform("shadowCoord", "vec3"),
        radius: 2,
        mapSize: mapSize(b),
      }),
    );
    return b.graph();
  };
  const tall = graphFor((b) => b.vec2(4, 8));
  expect(tall).not.toEqual(graphFor(() => 4));
  expect(tall).not.toEqual(graphFor(() => 8));
  // The map size enters as one vec2 divisor — the builder spells `b.vec2(4, 8)`
  // as a compose of two float constants — which is r187's
  // `vec2(1).div(mapSize)` per-axis texel size.
  const divides = reachable(tall, tall.color).filter(
    (node) => node.kind === "binary" && node.op === "divide",
  );
  const dividesByThePair = divides.filter((node) => {
    if (node.kind !== "binary") return false;
    const right: Node | undefined = tall.nodes[node.right];
    if (right?.kind !== "compose" || right.type !== "vec2") return false;
    const parts = right.parts.map((part) => tall.nodes[part]);
    return (
      parts.length === 2 &&
      parts.every(
        (part, index) =>
          part.kind === "constant" &&
          part.type === "float" &&
          part.value[0] === [4, 8][index],
      )
    );
  });
  expect(dividesByThePair.length, "the vec2 map size divides").toBeGreaterThan(
    0,
  );
});

it("rotates the disk through interleaved gradient noise of the screen position", () => {
  const b = new ShaderGraphBuilder("screen");
  const graph = build(
    b,
    shaderPcfShadowFilter(b, {
      depthTexture: "shadowMap",
      shadowCoord: b.uniform("shadowCoord", "vec3"),
      radius: 1,
      mapSize: 4,
    }),
  );
  const pixels = only(graph, graph.color, "screenCoordinate");
  expect(pixels).toMatchObject({ kind: "screenCoordinate" });
  // r187's constants: the dot-pair, the 52.9829189 scale, and one full turn.
  expect(hasConstant(graph, 52.9829189)).toBe(true);
  expect(hasConstant(graph, 2 * Math.PI)).toBe(true);
  const pair = reachable(graph, graph.color).find(
    (node) => node.kind === "constant" && node.type === "vec2",
  );
  expect(pair?.kind === "constant" ? [...pair.value] : []).toEqual([
    0.06711056, 0.00583715,
  ]);
});

it("compares the tap against the coordinator's z, not the texel against itself", () => {
  const b = new ShaderGraphBuilder("screen");
  const graph = build(
    b,
    shaderPcfShadowFilter(b, {
      depthTexture: "shadowMap",
      shadowCoord: b.uniform("shadowCoord", "vec3"),
      radius: 1,
      mapSize: 4,
    }),
  );
  const compares = reachable(graph, graph.color).flatMap((node) =>
    node.kind === "binary" && node.op === ">=" ? [node] : [],
  );
  expect(compares).toHaveLength(5);
  const coord = only(graph, graph.color, "uniform");
  expect(coord).toMatchObject({ name: "shadowCoord" });
  for (const compare of compares) {
    // The right operand is the `z` swizzle of the coordinator — a dropped
    // depth would compare a texel with itself and always read 1.
    const right: Node | undefined = graph.nodes[compare.right];
    expect(right).toMatchObject({ kind: "swizzle", pattern: "z" });
    expect(right?.kind === "swizzle" ? right.source : -1).toBe(0);
  }
});

it("keeps the five point taps distinct and re-derives each reference depth", () => {
  const b = new ShaderGraphBuilder("surface");
  const graph = build(
    b,
    shaderPointShadowFilter(b, {
      depthTexture: "shadowCube",
      bd3D: b.uniform("bd3D", "vec3"),
      distance: 4,
      radius: 3,
      mapSize: 4,
      near: 1,
      far: 5,
    }),
  );
  const cubes = reachable(graph, graph.color).filter(
    (node) => node.kind === "texture" && node.dimension === "cube",
  );
  expect(cubes).toHaveLength(5);
  // Five `maxAbs` divides — one per tap — is what recomputes the reference;
  // a dropped divide compares every tap against the center reference and is
  // caught here even when the browser fixture's row happens to agree.
  const divides = reachable(graph, graph.color).filter(
    (node) => node.kind === "binary" && node.op === "divide",
  );
  // Four: radius/mapSize, near*far/(range*dist), and two per depth offset are
  // not distinct nodes — count only those whose denominator is a `max` chain.
  const maxDivides = divides.filter((node) => {
    if (node.kind !== "binary") return false;
    const right: Node | undefined = graph.nodes[node.right];
    return right?.kind === "binary" && right.op === "max";
  });
  expect(maxDivides).toHaveLength(5);
});

it("builds the point tangent frame from the least-aligned axis", () => {
  const graphFor = (direction: readonly [number, number, number]) => {
    const b = new ShaderGraphBuilder("surface");
    return build(
      b,
      shaderPointShadowFilter(b, {
        depthTexture: "shadowCube",
        bd3D: direction,
        distance: 4,
        radius: 1,
        mapSize: 4,
        near: 1,
        far: 5,
      }),
    );
  };
  // A direction with |x| > |z| crosses with +Y; |x| <= |z| crosses with +X.
  // The two graphs differ because the selected axis is a different constant.
  expect(graphFor([1, 0, 0.5])).not.toEqual(graphFor([0.5, 0, 1]));
  const b = new ShaderGraphBuilder("surface");
  const graph = build(
    b,
    shaderPointShadowFilter(b, {
      depthTexture: "shadowCube",
      bd3D: [1, 0, 0.5],
      distance: 4,
      radius: 1,
      mapSize: 4,
      near: 1,
      far: 5,
    }),
  );
  // The axis is `vec3(0, 1, 0)` when x dominates, spelled as three constants.
  expect(hasConstant(graph, 0)).toBe(true);
  expect(hasConstant(graph, 1)).toBe(true);
});

it("subtracts near from far rather than reading a preset range", () => {
  const graphFor = (near: number, far: number) => {
    const b = new ShaderGraphBuilder("surface");
    return build(
      b,
      shaderPointShadowFilter(b, {
        depthTexture: "shadowCube",
        bd3D: [0, 0.6, 0.8],
        distance: 2,
        radius: 1,
        mapSize: 4,
        near,
        far,
      }),
    );
  };
  // Shifting near and far by the same amount keeps the range and the near*far
  // term's relationship but moves both constants, so the graphs differ; a
  // helper that ignored near and far would produce equal graphs.
  expect(graphFor(1, 5)).not.toEqual(graphFor(2, 6));
  expect(graphFor(1, 5)).not.toEqual(graphFor(5, 1));
});

it("omits the bias add when no bias is supplied", () => {
  const graphFor = (bias?: number) => {
    const b = new ShaderGraphBuilder("surface");
    build(
      b,
      shaderPointShadowFilter(b, {
        depthTexture: "shadowCube",
        bd3D: [0, 0.6, 0.8],
        distance: 2,
        radius: 1,
        mapSize: 4,
        near: 1,
        far: 5,
        ...(bias === undefined ? {} : { bias }),
      }),
    );
    return b.graph();
  };
  // A bias of zero still contributes the add and its constant; leaving it out
  // keeps the graph that little bit smaller, and a helper that always added
  // one would produce the same shape both times.
  const plain = graphFor(),
    zero = graphFor(0);
  expect(zero.nodes.length).toBeGreaterThan(plain.nodes.length);
  expect(zero).not.toEqual(plain);
  expect(graphFor(0.25)).not.toEqual(zero);
});
