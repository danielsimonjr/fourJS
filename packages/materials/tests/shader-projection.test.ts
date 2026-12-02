import { expect, it } from "vitest";
import {
  ShaderGraphBuilder,
  shaderScreenPosition,
  shaderScreenPositionFromClip,
  shaderViewPosition,
  shaderNormalFromDepth,
  shaderIsBackgroundDepth,
  shaderLogarithmicDepthToViewZ,
  shaderOrthographicDepthToViewZ,
  shaderViewZToLogarithmicDepth,
  shaderViewZToOrthographicDepth,
  shaderViewZToPerspectiveDepth,
  shaderViewZToReversedOrthographicDepth,
  shaderViewZToReversedPerspectiveDepth,
  shaderPerspectiveDepthToViewZ,
  shaderProjectionDepth,
  shaderViewportDepth,
  shaderViewportLinearDepth,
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

it("compiles orthographic, reversed and logarithmic viewport depth conversions", () => {
  const b = new ShaderGraphBuilder("screen");
  const near = b.uniform("near", "float"),
    far = b.uniform("far", "float"),
    viewZ = b.uniform("viewZ", "float"),
    depth = b.uniform("depth", "float");
  const ortho = shaderViewZToOrthographicDepth(b, viewZ, near, far);
  const revOrtho = shaderViewZToReversedOrthographicDepth(b, viewZ, near, far);
  const orthoBack = shaderOrthographicDepthToViewZ(b, depth, near, far, false);
  const revOrthoBack = shaderOrthographicDepthToViewZ(
    b,
    depth,
    near,
    far,
    true,
  );
  const revPersp = shaderViewZToReversedPerspectiveDepth(b, viewZ, near, far);
  const revPerspBack = shaderPerspectiveDepthToViewZ(
    b,
    depth,
    near,
    far,
    true,
  );
  const log = shaderViewZToLogarithmicDepth(b, viewZ, near, far);
  const logBack = shaderLogarithmicDepthToViewZ(b, depth, near, far);
  b.output.color = b.vec4(
    ortho,
    revOrtho,
    shaderViewZToLogarithmicDepth(b, viewZ, near, far),
    revPerspBack,
  );
  const graph = b.graph();
  expect(graph.nodes.some((node) => node.kind === "unary")).toBe(true);
  expect(graph.nodes.length).toBeGreaterThan(12);
  const more = new ShaderGraphBuilder("screen");
  const n2 = more.uniform("near", "float"),
    f2 = more.uniform("far", "float"),
    v2 = more.uniform("viewZ", "float"),
    d2 = more.uniform("depth", "float");
  more.output.color = more.vec4(
    shaderOrthographicDepthToViewZ(more, d2, n2, f2, true),
    shaderViewZToReversedPerspectiveDepth(more, v2, n2, f2),
    shaderLogarithmicDepthToViewZ(more, d2, n2, f2),
    shaderPerspectiveDepthToViewZ(more, d2, n2, f2, true),
  );
  expect(more.graph().nodes.length).toBeGreaterThan(8);
});

it("compiles viewport linear depth from a sampled depth input", () => {
  const b = new ShaderGraphBuilder("screen");
  const near = b.uniform("near", "float"),
    far = b.uniform("far", "float");
  const sampled = b.sampler("sourceDepth", b.uv()).swizzle("x");
  b.output.color = b.vec4(
    shaderViewportLinearDepth(b, sampled, near, far, {
      perspective: true,
      reversedDepth: true,
    }),
    shaderViewportDepth(b, "linearDepth", {
      near,
      far,
      inputDepth: sampled,
      perspective: false,
    }),
    0,
    1,
  );
  expect(b.graph().nodes.some((node) => node.kind === "texture")).toBe(true);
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
