import { expect, it } from "vitest";
import {
  NodeMaterialBuilder,
  ShaderGraphBuilder,
  shaderBrdfGgx,
  shaderBrdfLambert,
  shaderBrdfSheen,
  shaderDFGLUT,
  shaderDGGX,
  shaderDGGXAnisotropic,
  shaderFSchlick,
  shaderGetGeometryRoughness,
  shaderGetRoughness,
  shaderSchlickToF0,
  shaderVGGXSmithCorrelated,
  shaderVGGXSmithCorrelatedAnisotropic,
} from "../src/index.js";
import type { ShaderGraph } from "../src/shader-graph.js";

/** The node kinds and unary/binary ops a graph contains, for structural checks. */
function ops(graph: ShaderGraph) {
  return graph.nodes.flatMap((node) => {
    if (node.kind === "unary") return [`unary:${node.op}`];
    if (node.kind === "binary") return [`binary:${node.op}`];
    return [];
  });
}

/** Every new helper builds a graph whose nodes the analyser accepted. */
it("compiles one node graph per BSDF helper", () => {
  const b = new ShaderGraphBuilder("screen");
  const u = b.uv().swizzle("x"),
    v = b.uv().swizzle("y");
  b.output.color = b.vec4(
    shaderBrdfLambert(b, { diffuseColor: b.vec3(u, v, 0.5) }).swizzle("x"),
    shaderDGGX(b, { alpha: u, dotNH: v }),
    shaderFSchlick(b, { f0: u, f90: 1, dotVH: v }),
    shaderVGGXSmithCorrelated(b, { alpha: u, dotNL: v, dotNV: u }),
  );
  const first = b.graph();
  expect(first.nodes.length).toBeGreaterThan(10);
  expect(ops(first)).toContain("unary:exp2");
  expect(ops(first)).toContain("unary:sqrt");

  const c = new ShaderGraphBuilder("screen");
  const cu = c.uv().swizzle("x"),
    cv = c.uv().swizzle("y");
  c.output.color = c.vec4(
    shaderSchlickToF0(c, {
      f: c.vec3(cu, cv, 0.5),
      f90: 1,
      dotVH: cv,
    }).swizzle("x"),
    shaderDGGXAnisotropic(c, {
      alphaT: cu,
      alphaB: cv,
      dotNH: cu,
      dotTH: cv,
      dotBH: cu,
    }),
    0,
    1,
  );
  expect(ops(c.graph())).toContain("unary:saturate");

  const d = new ShaderGraphBuilder("screen");
  const du = d.uv().swizzle("x"),
    dv = d.uv().swizzle("y");
  d.output.color = d.vec4(
    shaderVGGXSmithCorrelatedAnisotropic(d, {
      alphaT: du,
      alphaB: dv,
      dotTV: du,
      dotBV: dv,
      dotTL: dv,
      dotBL: du,
      dotNV: du,
      dotNL: dv,
    }),
    0,
    0,
    1,
  );
  expect(ops(d.graph())).toContain("unary:length");
});

it("uses the exp2 Fresnel fit rather than pow(1 - dotVH, 5)", () => {
  const b = new ShaderGraphBuilder("screen");
  b.output.color = b.vec4(
    shaderFSchlick(b, { f0: 0.04, f90: 1, dotVH: 0.5 }),
    0,
    0,
    1,
  );
  const graph = b.graph();
  expect(ops(graph)).toContain("unary:exp2");
  expect(ops(graph).some((op) => op === "binary:pow")).toBe(false);
  // The fit and the classic power form differ materially at dotVH = 0.5.
  const fit = 2 ** (0.5 * (-5.55473 * 0.5 - 6.98316));
  expect(fit).toBeCloseTo(0.033954, 6);
  expect(0.5 ** 5).toBeCloseTo(0.03125, 8);
  expect(Math.abs(fit - 0.5 ** 5)).toBeGreaterThan(0.001);
});

it("floors the punctual-light roughness before squaring it", () => {
  const b = new ShaderGraphBuilder("screen");
  b.output.color = b.vec4(
    shaderBrdfGgx(b, {
      lightDirection: [0, 0, 1],
      f0: 0.04,
      f90: 1,
      roughness: b.uv().swizzle("x"),
      normalView: [0, 0, 1],
      viewDirection: [0, 0, 1],
    }),
    0,
    0,
    1,
  );
  const graph = b.graph();
  expect(
    graph.nodes.some(
      (node) =>
        node.kind === "constant" &&
        node.type === "float" &&
        node.value[0] === 0.045,
    ),
  ).toBe(true);
});

it("builds the sheen lobe with its Charlie distribution and Neubelt visibility", () => {
  const b = new ShaderGraphBuilder("screen");
  b.output.color = b.vec4(
    shaderBrdfSheen(b, {
      lightDirection: [0.2, 0.3, 1],
      normalView: [0, 0, 1],
      viewDirection: [0, 0, 1],
      sheen: [0.4, 0.5, 0.6],
      sheenRoughness: b.uv().swizzle("y"),
    }),
    1,
  );
  const graph = b.graph();
  // `pow` is the Charlie exponent; `saturate` clamps the Neubelt visibility.
  expect(ops(graph)).toContain("binary:pow");
  expect(ops(graph)).toContain("unary:saturate");
  expect(graph.nodes.length).toBeGreaterThan(20);
});

it("switches to the anisotropic branch only when anisotropy is supplied", () => {
  const build = (anisotropic: boolean) => {
    const b = new ShaderGraphBuilder("screen");
    const u = b.uv().swizzle("x");
    b.output.color = b.vec4(
      shaderBrdfGgx(b, {
        lightDirection: [0.2, 0.3, 1],
        f0: 0.04,
        f90: 1,
        roughness: u,
        normalView: [0, 0, 1],
        viewDirection: [0, 0, 1],
        ...(anisotropic
          ? {
              anisotropy: {
                tangent: [1, 0, 0],
                bitangent: [0, 1, 0],
                alphaT: u,
              },
            }
          : {}),
      }),
      0,
      0,
      1,
    );
    return b.graph();
  };
  // The anisotropic branch computes two tangentially weighted vector lengths.
  expect(ops(build(false)).filter((op) => op === "unary:length")).toHaveLength(
    0,
  );
  expect(ops(build(true)).filter((op) => op === "unary:length")).toHaveLength(
    2,
  );
  // r187 still floors perceptual roughness at 0.045 before squaring, then
  // clamps `alphaT` up to that `alpha` — the floor is not an isotropic-only
  // term.
  expect(
    build(true).nodes.some(
      (node) =>
        node.kind === "constant" &&
        node.type === "float" &&
        node.value[0] === 0.045,
    ),
  ).toBe(true);
});

it("keeps getGeometryRoughness at zero without a normal stream", () => {
  const build = (hasNormals: boolean) => {
    const b = new ShaderGraphBuilder("screen");
    b.output.color = b.vec4(
      shaderGetGeometryRoughness(b, {
        normalViewGeometry: b.vec3(b.uv(), 0),
        hasNormals,
      }),
      0,
      0,
      1,
    );
    return b.graph();
  };
  expect(ops(build(false))).not.toContain("unary:dFdx");
  expect(ops(build(true))).toContain("unary:dFdx");
  expect(ops(build(true))).toContain("unary:dFdy");
});

it("adds the floored roughness to the geometric term", () => {
  const b = new ShaderGraphBuilder("screen");
  b.output.color = b.vec4(
    shaderGetRoughness(b, {
      roughness: b.uv().swizzle("x"),
      normalViewGeometry: b.vec3(b.uv(), 0),
    }),
    0,
    0,
    1,
  );
  const graph = b.graph();
  const constants = graph.nodes.flatMap((node) =>
    node.kind === "constant" && node.type === "float" ? [node.value[0]] : [],
  );
  expect(constants).toContain(0.045);
  expect(constants).toContain(1);
  expect(ops(graph)).toContain("binary:min");
  expect(ops(graph)).toContain("binary:max");
});

it("samples the DFG table as a vec2 under the default sampler name", () => {
  const b = new NodeMaterialBuilder();
  const table = shaderDFGLUT(b, {
    roughness: b.uv().swizzle("x"),
    dotNV: b.uv().swizzle("y"),
  });
  b.output.color = b.vec4(table, 0, 1);
  const material = b.build();
  expect(material.reflection.textures.map(({ name }) => name)).toContain(
    "dfgLut",
  );
  const named = new NodeMaterialBuilder();
  named.output.color = named.vec4(
    shaderDFGLUT(named, {
      roughness: named.uv().swizzle("x"),
      dotNV: named.uv().swizzle("y"),
      sampler: "table",
    }),
    0,
    1,
  );
  expect(named.build().reflection.textures.map(({ name }) => name)).toContain(
    "table",
  );
});
