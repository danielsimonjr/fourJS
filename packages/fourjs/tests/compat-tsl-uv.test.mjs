import { expect, it } from "vitest";
import { ShaderGraphBuilder, shaderConvertNode } from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import ramps from "../../../tests/browser/fixtures/recorded/materialx-ramps-page.json" with { type: "json" };
import {
  uv,
  vec2,
  vec3,
  vec4,
  float,
  int,
  mat4,
  fromExpression,
} from "../src/compat/tsl-core.js";
import * as T from "../src/compat/tsl-uv.js";

function graph(value, domain = "screen", offset = false) {
  const b = new ShaderGraphBuilder(domain);
  if (offset) b.output.positionOffset = b.vec3(1, 0, 0);
  const expr = value.build(b);
  expect(value.build(b)).toBe(expr);
  b.output.color = shaderConvertNode(b, expr, "vec4");
  return b.graph();
}
function emit(value, domain, offset) {
  const g = graph(value, domain, offset);
  expect(emitShaderGraphGlsl(g).fragment).toBeTruthy();
  expect(emitShaderGraphWgsl(g).code).toBeTruthy();
  return g.nodes;
}
function evaluate(value, p = [0, 0]) {
  return evaluateScreenGraph(graph(value), { uv: p });
}
function near(value, expected) {
  for (const [i, n] of expected.entries()) expect(value[i]).toBeCloseTo(n, 5);
}

it("rotates about authored pivots, follows Euler order and snapshots variables", () => {
  const angle = float(Math.PI / 2).toVar();
  const rotated = T.rotateUV(uv(), angle);
  angle.assign(0);
  near(evaluate(rotated, [1, 0.5]), [0.5, 1]);
  near(evaluate(T.rotateUV(uv(), angle), [1, 0.5]), [1, 0.5]);
  near(
    evaluate(T.rotateUV(uv(), Math.PI, vec2(0)), [0.5, 0.25]),
    [-0.5, -0.25],
  );
  near(evaluate(T.rotate(vec2(1, 0), Math.PI / 2)), [0, 1]);
  const p = vec3(1, 0, 0),
    r = vec3(Math.PI / 2, 0, Math.PI / 2);
  near(evaluate(T.rotate(p, r)), [0, 0, 1]);
  near(evaluate(T.rotate(p, r, "ZYX")), [0, 1, 0]);
  near(evaluate(T.spherizeUV(vec2(1, 0.5), 2)), [1.0625, 0.5]);
  near(evaluate(T.mx_rotate2d(vec2(1, 0), 90)), [0, -1]);
  emit(T.mx_rotate3d(p, 90));
  emit(T.mx_rotate3d(p, 42, vec3(0, 0, 1)));
  expect(() => graph(T.rotate(p, r, "bad"))).toThrow(/order/);
  expect(() => graph(T.rotate(p, 2))).toThrow(/Euler/);
  expect(() => T.rotateUV({ build: () => 0 }, 1)).toThrow(/operand/);
  const foreign = fromExpression(new ShaderGraphBuilder().uv());
  expect(() => graph(T.checker(foreign))).toThrow();
});

it("routes UV, atlas, disk and noise expressions through both native emitters", () => {
  const g = emit(T.spritesheetUV(vec2(3, 4)));
  expect(g).toContainEqual(
    expect.objectContaining({ kind: "attribute", name: "uv" }),
  );
  const atlas = emit(T.spritesheetUV(vec2(5, 3), vec2(0.25, 0.5), -1.25));
  expect(atlas.some((n) => n.op === "floor")).toBe(true);
  expect(atlas.some((n) => n.op === "ceil")).toBe(true);
  emit(T.checker());
  expect(emit(T.shapeCircle()).some((n) => n.op === "fwidth")).toBe(false);
  expect(
    emit(T.shapeCircle(uv(), { alphaToCoverage: true, samples: 4 })).some(
      (n) => n.op === "fwidth",
    ),
  ).toBe(true);
  emit(T.vogelDiskSample(int(1), int(17), 0.5));
  const ign = T.interleavedGradientNoise(vec2(3, 8));
  near(evaluate(ign), [(52.9829189 * (3 * 0.06711056 + 8 * 0.00583715)) % 1]);
  emit(T.triNoise3D(vec3(1, 0.2, -3), 0.5, 2));
  near(evaluate(T.equirectDirection(), [0.5, 0.5]), [1, 0, 0]);
  near(evaluate(T.equirectDirection(vec2(0.75, 0.5))), [0, 0, 1]);
  emit(T.equirectUV(vec3(0, 1, 0)));
  emit(T.equirectUV(), "surface");
});

it("keeps destination size, relative viewport coordinates and bindable screen textures distinct", () => {
  for (const [value, kind] of [
    [T.screenCoordinate, "screenCoordinate"],
    [T.screenSize, "screenSize"],
    [T.screenDPR, "screenDPR"],
    [T.screenUV, "screenCoordinate"],
    [T.viewport, "viewport"],
    [T.viewportSize, "viewport"],
    [T.viewportCoordinate, "screenCoordinate"],
    [T.viewportUV, "viewport"],
  ])
    expect(emit(value).some((n) => n.kind === kind)).toBe(true);
  const rect = emit(T.viewportUV);
  expect(rect.some((n) => n.op === "subtract")).toBe(true);
  expect(rect.some((n) => n.op === "divide")).toBe(true);
  for (const [value, name] of [
    [T.viewportTexture(), "viewportColor"],
    [T.viewportSharedTexture(uv(), null), "viewportShared"],
    [T.viewportMipTexture(T.screenUV, 2), "viewportColor"],
    [T.viewportOpaqueMipTexture(), "viewportColor"],
    [T.viewportDepthTexture(), "sourceDepth"],
  ])
    expect(emit(value)).toContainEqual(
      expect.objectContaining({ kind: "texture", name }),
    );
  expect(emit(T.viewportSafeUV()).some((n) => n.op === "<")).toBe(true);
  expect(
    emit(T.viewportSafeUV(vec2(0.25), 0.5, true)).some((n) => n.op === ">"),
  ).toBe(true);
  expect(() => graph(T.viewportUV, "surface")).toThrow(/screen/);
  expect(() => graph(T.pointUV, "screen")).toThrow(/surface/);
});

it("binds real geometry, view-dependent material captures and face orientation", () => {
  for (const value of [
    T.positionGeometry,
    T.positionLocal,
    T.positionWorld,
    T.positionWorldDirection,
    T.normalGeometry,
    T.normalWorldGeometry,
    T.cameraPosition,
    T.frontFacing,
    T.faceDirection,
    T.pointUV,
    T.depth,
    T.reflectVector,
    T.reflectView,
    T.getParallaxCorrectNormal(T.reflectVector, vec3(2), vec3(0)),
  ])
    emit(value, "surface");
  const nodes = emit(T.matcapUV, "surface", true);
  expect(nodes).toContainEqual(
    expect.objectContaining({ kind: "matcapUv", worldNormal: true }),
  );
  expect(nodes.some((n) => n.kind === "viewProjection")).toBe(true);
});

it("round-trips projection coordinates and conventional and reversed depth", () => {
  const p = vec3(0.25, 0.75, -0.5);
  const coords = T.getScreenPosition(p, mat4());
  near(evaluate(coords), [0.625, 0.125]);
  near(
    evaluate(T.getScreenPositionFromClip(vec4(1, 3, -2, 4))),
    [0.625, 0.125],
  );
  near(evaluate(T.getViewPosition(coords, 0.25, mat4())), [0.25, 0.75, -0.5]);
  near(
    evaluate(T.getViewPosition(coords, 0.25, mat4(), "zero-to-one")),
    [0.25, 0.75, 0.25],
  );
  for (const [to, reverse, reversed, expected] of [
    [T.viewZToPerspectiveDepth, T.perspectiveDepthToViewZ, false, 8 / 9],
    [T.viewZToOrthographicDepth, T.orthographicDepthToViewZ, false, 4 / 9],
    [T.viewZToReversedPerspectiveDepth, T.perspectiveDepthToViewZ, true, 1 / 9],
    [
      T.viewZToReversedOrthographicDepth,
      T.orthographicDepthToViewZ,
      true,
      5 / 9,
    ],
  ]) {
    const z = to(-5, 1, 10);
    near(evaluate(z), [expected]);
    near(evaluate(reverse(z, 1, 10, reversed)), [-5]);
  }
  emit(T.isBackgroundDepth(1));
  emit(T.isBackgroundDepth(0, "reversed-zero-to-one"));
  emit(
    T.logarithmicDepthToViewZ(T.viewZToLogarithmicDepth(-3, 1, 100), 1, 100),
  );
});

it("matches the r187 MaterialX ramp and placement pixels on both recorded backends", () => {
  const p = uv().mul(2).sub(0.5);
  const gradients = vec4(
    T.mx_ramplr(0, 1, p),
    T.mx_ramptb(1, 0, p),
    T.mx_ramp4(1, 0.25, 0.5, 0, p),
    1,
  );
  const split = vec4(
    T.mx_splitlr(0.25, 0.75, 0.45),
    T.mx_splittb(0, 1, 0.57),
    T.mx_aastep(0.85, uv().dot(vec2(1, 0.7))),
    1,
  );
  const place = (order) =>
    vec4(
      T.mx_place2d(
        uv(),
        vec2(0.25, 0.5),
        vec2(2, 0.5),
        90,
        vec2(0.125, -0.25),
        order,
      ),
      T.mx_transform_uv(vec2(2, -1), vec2(0.125, 0.5)).x,
      1,
    );
  const defaults = vec4(T.mx_place2d(), T.mx_ramptb(0, 1), 1);
  expect(emit(split).some((n) => n.op === "dFdx")).toBe(true);
  emit(place(uv().x));
  near(evaluate(T.mx_transform_uv(), [0.25, 0.3]), [0.25, 0.3]);
  for (const backend of ["webgl", "webgpu"]) {
    const reference = recordedPage(ramps).inOrder(backend);
    for (const recipe of [
      gradients,
      null,
      place(0),
      place(1),
      null,
      defaults,
    ]) {
      const pixels = reference("frame");
      if (!recipe) continue; // Derivatives and dynamic comparisons require the GPU.
      const g = graph(recipe);
      for (let i = 0; i < 64; i++) {
        const u = ((i % 8) + 0.5) / 8,
          v = (Math.floor(i / 8) + 0.5) / 8;
        const result = evaluateScreenGraph(g, {
          uv: [u, backend === "webgl" ? v : 1 - v],
        });
        near(result, pixels.slice(4 * i, 4 * i + 4));
      }
    }
  }
});

it("builds the native bounded lattice kernels with planar and volumetric layouts", () => {
  function fields(value) {
    return emit(value, "surface").filter((n) => n.kind === "materialXNoise");
  }
  for (const [sample, field, width] of [
    [T.mx_noise_float, "perlin", 1],
    [T.mx_noise_vec3, "perlin", 3],
    [T.mx_noise_vec4, "perlin", 4],
    [T.mx_cell_noise_float, "cell", 1],
    [T.mx_cell_noise_vec3, "cell", 3],
    [T.mx_fractal_noise_float_2d, "fractal", 1],
    [T.mx_fractal_noise_float, "fractal", 1],
    [T.mx_fractal_noise_vec2, "fractal", 2],
    [T.mx_fractal_noise_vec3, "fractal", 3],
    [T.mx_fractal_noise_vec4, "fractal", 4],
    [T.mx_worley_noise_float_2d, "worley", 1],
    [T.mx_worley_noise_float_3d, "worley", 1],
    [T.mx_worley_noise_float, "worley", 1],
    [T.mx_worley_noise_vec2, "worley", 2],
    [T.mx_worley_noise_vec3, "worley", 3],
    [T.mx_worley_noise_vec3_style, "worley", 3],
  ])
    expect(fields(sample())).toEqual([
      expect.objectContaining({ field, channels: width }),
    ]);
  const point = vec3(1, 2, 3);
  expect(fields(T.mx_unifiednoise2d(1))[0].field).toBe("cell");
  expect(fields(T.mx_unifiednoise3d(2, point))[0].field).toBe("worley");
  expect(fields(T.mx_unifiednoise2d(0))[0].field).toBe("perlin");
  expect(fields(T.mx_unifiednoise3d(3))[0].field).toBe("fractal");
  const dynamic = T.mx_unifiednoise2d(
    uv().x,
    uv(),
    vec2(2),
    vec2(1),
    0.75,
    -1,
    2,
    float(1),
    int(4),
    2,
    0.25,
    1,
  );
  expect(fields(dynamic).map((n) => n.field)).toEqual([
    "perlin",
    "cell",
    "worley",
    "fractal",
  ]);
  expect(() => graph(T.mx_cell_noise_float(float(2)), "surface")).toThrow(
    /noise|position/,
  );
});
