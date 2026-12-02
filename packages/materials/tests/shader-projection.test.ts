import { expect, it } from "vitest";
import {
  ShaderGraphBuilder,
  shaderScreenPosition,
  shaderScreenPositionFromClip,
  shaderViewPosition,
  shaderNormalFromDepth,
  shaderIsBackgroundDepth,
  shaderViewZToPerspectiveDepth,
  shaderPerspectiveDepthToViewZ,
  shaderProjectionDepth,
  shaderViewportDepth,
} from "../src/index.js";
import type { DepthRange } from "@fourjs/math";

it("projects a view point through the same graph as an explicit clip position", () => {
  function graph(explicit: boolean) {
    const b = new ShaderGraphBuilder("screen");
    const point = b.uniform("point", "vec3"),
      matrix = b.uniform("projection", "mat4");
    const uv = explicit
      ? shaderScreenPositionFromClip(b, matrix.multiply(b.vec4(point, 1)))
      : shaderScreenPosition(b, point, matrix);
    b.output.color = b.vec4(uv, 0, 1);
    return b.graph();
  }
  expect(graph(false)).toEqual(graph(true));
});

it("reconstructs reversed depth using the supplied reversed projection and zero-to-one clip space", () => {
  function graph(range: DepthRange) {
    const b = new ShaderGraphBuilder("screen");
    const p = shaderViewPosition(
      b,
      b.uniform("uvIn", "vec2"),
      b.uniform("depth", "float"),
      b.uniform("inverseProjection", "mat4"),
      range,
    );
    b.output.color = b.vec4(p, 1);
    return b.graph();
  }
  expect(graph("reversed-zero-to-one")).toEqual(graph("zero-to-one"));
  expect(graph("negative-one-to-one")).not.toEqual(graph("zero-to-one"));
});

it("encodes perspective round trip and r187 viewport depth scopes", () => {
  const b = new ShaderGraphBuilder("screen");
  const near = b.uniform("near", "float"),
    far = b.uniform("far", "float"),
    viewZ = b.uniform("viewZ", "float"),
    depth = b.uniform("depth", "float");
  const encoded = shaderViewZToPerspectiveDepth(b, viewZ, near, far);
  const decoded = shaderPerspectiveDepthToViewZ(b, encoded, near, far, false);
  const log = shaderProjectionDepth(b, depth, near, far, true);
  b.output.color = b.vec4(
    shaderViewportDepth(b, "depth", { viewZ, near, far }),
    shaderViewportDepth(b, "linearDepth", { viewZ, near, far }),
    decoded,
    log,
  );
  const graph = b.graph();
  expect(graph.nodes.some((node) => node.kind === "binary")).toBe(true);
  expect(graph.nodes.length).toBeGreaterThan(4);
});

it("uses a nine-tap depth reconstruction and depth-range-specific background predicate", () => {
  for (const range of [
    "negative-one-to-one",
    "zero-to-one",
    "reversed-zero-to-one",
  ] as const) {
    const b = new ShaderGraphBuilder("screen");
    const normal = shaderNormalFromDepth(
      b,
      b.uv(),
      "sourceDepth",
      b.uniform("inverse", "mat4"),
      range,
    );
    const depth = b.sampler("sourceDepth").swizzle("x");
    const predicate = shaderIsBackgroundDepth(b, depth, range);
    b.output.color = b.vec4(normal, predicate);
    const graph = b.graph();
    expect(graph.nodes.filter((n) => n.kind === "texture")).toHaveLength(10);
    expect(graph.nodes).toContainEqual(
      expect.objectContaining({
        kind: "binary",
        op: range === "reversed-zero-to-one" ? "<=" : ">=",
      }),
    );
  }
});
