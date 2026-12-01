import { expect, it } from "vitest";
import {
  ShaderGraphBuilder,
  materialXDirectionalRamp,
  materialXFourCornerRamp,
  materialXHeightToNormal,
  materialXPlace2d,
  materialXAntialiasedStep,
} from "../src/index.js";
it("serializes primary UV ramps, scalar edge widths and dynamic placement order", () => {
  const b = new ShaderGraphBuilder("surface");
  const placed = materialXPlace2d(b, b.uv(), {
    operationOrder: b.uniform("order", "float"),
  });
  const corners = materialXFourCornerRamp(
    b,
    [0, 1, 0],
    [1, 0, 0],
    [0, 0, 1],
    [1, 1, 1],
    placed,
  );
  b.output.color = b.vec4(
    corners,
    materialXDirectionalRamp(b, "y", 0, 1, undefined, 0.5),
  );
  expect(JSON.parse(JSON.stringify(b.graph()))).toEqual(b.graph());
  expect(b.typeOf(materialXPlace2d(b, b.uv(), { operationOrder: 1 }))).toBe(
    "vec2",
  );
  expect(b.typeOf(materialXPlace2d(b, b.uv()))).toBe("vec2");
  expect(b.typeOf(materialXFourCornerRamp(b, 0, 0.25, 0.5, 1))).toBe("float");
  expect(() => materialXDirectionalRamp(b, "x", 0, 1, b.constant(0))).toThrow(
    /vec2/,
  );
  expect(() => materialXAntialiasedStep(b, b.uv(), b.constant(0))).toThrow(
    /scalar/,
  );
  expect(() => materialXAntialiasedStep(b, 0, b.uv())).toThrow(/scalar/);
  expect(() => materialXPlace2d(b, b.uv(), { scale: 3 })).toThrow(/vec2/);
  expect(() => materialXPlace2d(b, b.constant(1))).toThrow(/vec2/);
});

it("retains the height, UV derivatives and flat-normal fallback in portable MaterialX graphs", () => {
  for (const explicit of [false, true]) {
    const b = new ShaderGraphBuilder("surface");
    const height = b.uniform("height", "float");
    const uv = explicit ? b.attribute("uv1") : undefined;
    const normal = materialXHeightToNormal(
      b,
      height,
      explicit ? b.uniform("strength", "float") : undefined,
      uv,
    );
    expect(b.typeOf(normal)).toBe("vec3");
    b.output.color = b.vec4(normal, 1);
    const graph = b.graph();
    const coord = graph.nodes.findIndex(
      (node) =>
        node.kind === "attribute" && node.name === (explicit ? "uv1" : "uv"),
    );
    expect(coord).toBeGreaterThanOrEqual(0);
    for (const op of ["dFdx", "dFdy"]) {
      const gradient = graph.nodes.filter(
        (n) => n.kind === "unary" && n.op === op,
      );
      expect(gradient).toHaveLength(2);
      expect(gradient).toContainEqual({ kind: "unary", op, source: coord });
    }
    expect(graph.nodes).toContainEqual({
      kind: "constant",
      type: "vec3",
      value: [0, 0, 1],
    });
    expect(graph.nodes).toContainEqual(
      expect.objectContaining({ kind: "binary", op: "cross" }),
    );
    expect(
      graph.nodes.filter((n) => n.kind === "uniform").map((n) => n.name),
    ).toEqual(explicit ? ["height", "strength"] : ["height"]);
    expect(JSON.parse(JSON.stringify(graph))).toEqual(graph);
  }
});
