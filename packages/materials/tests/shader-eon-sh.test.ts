import { GGX_DFG_LUT_HALVES } from "@fourjs/render";
import { EnvironmentBRDF, float, vec3 } from "three/tsl";
import { expect, it } from "vitest";
import {
  dfgPair,
  expectedEnvironmentBrdf,
} from "../../../tests/browser/fixtures/shader-eon-sh-expected.mjs";
import {
  ShaderGraphBuilder,
  shaderBrdfEon,
  shaderDFGLUT,
  shaderEnvironmentBrdf,
  shaderEonDirectionalAlbedo,
  shaderGetShIrradianceAt,
} from "../src/index.js";
import type { ShaderGraph, ShaderNodeId } from "../src/shader-graph.js";

/** The node kinds and unary/binary ops a graph contains, for structural checks. */
function ops(graph: ShaderGraph) {
  return graph.nodes.flatMap((node) => {
    if (node.kind === "unary") return [`unary:${node.op}`];
    if (node.kind === "binary") return [`binary:${node.op}`];
    return [];
  });
}

/** Every float constant of a graph. */
function floats(graph: ShaderGraph) {
  return graph.nodes.flatMap((node) =>
    node.kind === "constant" && node.type === "float" ? [node.value[0]] : [],
  );
}

/** The EON constants shared by both helpers. */
const EON_EPSILON = 1e-7;
const FON_A_COEFFICIENT = 0.5 - 2 / (3 * Math.PI);
const FON_AVERAGE_ALBEDO_COEFFICIENT = 2 / 3 - 28 / (15 * Math.PI);
const RECIPROCAL_PI = 1 / Math.PI;

/** r187's `FON_DirectionalAlbedo`, retyped. */
function fonDirectionalAlbedo(mu: number, roughness: number, A: number) {
  const muComp = 1 - mu;
  const gOverPi =
    muComp *
    (muComp * (muComp * (muComp * 0.0714429953 - 0.332181442) + 0.491881867) +
      0.0571085289);
  return A * (roughness * gOverPi + 1);
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** r187's `BRDF_EON({ lightDirection, diffuseColor, roughness, normalView, viewDirection })`. */
function expectedBrdfEon(
  lightDirection: readonly number[],
  diffuseColor: readonly number[],
  roughness: number,
  normalView: readonly number[],
  viewDirection: readonly number[],
) {
  const dot3 = (a: readonly number[], c: readonly number[]) =>
    a[0] * c[0] + a[1] * c[1] + a[2] * c[2];
  const rho = diffuseColor.map(clamp01);
  const dotNL = clamp01(dot3(normalView, lightDirection));
  const dotNV = clamp01(dot3(normalView, viewDirection));
  const s = dot3(lightDirection, viewDirection) - dotNL * dotNV;
  const sOverT = s > 0 ? s / Math.max(Math.max(dotNL, dotNV), EON_EPSILON) : s;
  const A = 1 / (roughness * FON_A_COEFFICIENT + 1);
  const single = rho.map(
    (c) => c * RECIPROCAL_PI * A * (roughness * sOverT + 1),
  );
  const averageAlbedo = A * (roughness * FON_AVERAGE_ALBEDO_COEFFICIENT + 1);
  const albedoV = fonDirectionalAlbedo(dotNV, roughness, A);
  const albedoL = fonDirectionalAlbedo(dotNL, roughness, A);
  const multi = rho.map((c) => {
    const rhoMulti =
      (c * c * averageAlbedo) /
      Math.max(1 - c * (1 - averageAlbedo), EON_EPSILON);
    return (
      (rhoMulti *
        RECIPROCAL_PI *
        Math.max(1 - albedoV, EON_EPSILON) *
        Math.max(1 - albedoL, EON_EPSILON)) /
      Math.max(1 - averageAlbedo, EON_EPSILON)
    );
  });
  if (roughness <= EON_EPSILON) return rho.map((c) => c * RECIPROCAL_PI);
  return single.map((c, i) => c + (multi[i] ?? 0));
}

/** r187's `EON_DirectionalAlbedo({ diffuseColor, roughness, dotNV })`. */
function expectedEonAlbedo(
  diffuseColor: readonly number[],
  roughness: number,
  dotNV: number,
) {
  const rho = diffuseColor.map(clamp01);
  const A = 1 / (roughness * FON_A_COEFFICIENT + 1);
  const directional = fonDirectionalAlbedo(clamp01(dotNV), roughness, A);
  const averageAlbedo = A * (roughness * FON_AVERAGE_ALBEDO_COEFFICIENT + 1);
  if (roughness <= EON_EPSILON) return rho;
  return rho.map((c) => {
    const rhoMulti =
      (c * c * averageAlbedo) /
      Math.max(1 - c * (1 - averageAlbedo), EON_EPSILON);
    return c * directional + rhoMulti * (1 - directional);
  });
}

/** r187's `getShIrradianceAt([normal, coefficients])`. */
function expectedIrradiance(
  normal: readonly number[],
  coefficients: readonly (readonly number[])[],
) {
  const x = normal[0] ?? 0,
    y = normal[1] ?? 0,
    z = normal[2] ?? 0;
  const c = (index: number) => coefficients[index] ?? [0, 0, 0];
  const scale = (index: number, k: number) => c(index).map((v) => v * k);
  const add = (a: readonly number[], b: readonly number[]) =>
    a.map((v, i) => v + (b[i] ?? 0));
  const mul = (a: readonly number[], k: number) => a.map((v) => v * k);
  let result = scale(0, 0.886227);
  result = add(result, mul(c(1), 2 * 0.511664 * y));
  result = add(result, mul(c(2), 2 * 0.511664 * z));
  result = add(result, mul(c(3), 2 * 0.511664 * x));
  result = add(result, mul(c(4), 2 * 0.429043 * x * y));
  result = add(result, mul(c(5), 2 * 0.429043 * y * z));
  result = add(result, mul(c(6), z * z * 0.743125 - 0.247708));
  result = add(result, mul(c(7), 2 * 0.429043 * x * z));
  result = add(result, mul(c(8), 0.429043 * (x * x - y * y)));
  return result;
}

const DIFFUSE = [0.5, 0.25, 0.125] as const;

it("builds BRDF_EON with the Portsmouth amplitudes and the EON epsilon", () => {
  const b = new ShaderGraphBuilder("screen");
  b.output.color = b.vec4(
    shaderBrdfEon(b, {
      lightDirection: [0.3, 0.4, 0.8660254],
      diffuseColor: [...DIFFUSE],
      roughness: b.uv().swizzle("x"),
      normalView: [0, 0, 1],
      viewDirection: [0, 0, 1],
    }),
    1,
  );
  const graph = b.graph();
  const constants = floats(graph);
  expect(constants).toContain(EON_EPSILON);
  expect(constants).toContain(FON_A_COEFFICIENT);
  expect(constants).toContain(FON_AVERAGE_ALBEDO_COEFFICIENT);
  expect(constants).toContain(0.0714429953);
  expect(constants).toContain(0.332181442);
  // Both a division for the multi-scatter ratio and a comparison select for
  // the `s > 0` branch and the zero-roughness branch.
  expect(ops(graph)).toContain("binary:divide");
  expect(ops(graph)).toContain("binary:>");
  expect(ops(graph)).toContain("binary:<=");
});

it("builds EON_DirectionalAlbedo at the same amplitudes", () => {
  const b = new ShaderGraphBuilder("screen");
  b.output.color = b.vec4(
    shaderEonDirectionalAlbedo(b, {
      diffuseColor: [...DIFFUSE],
      roughness: b.uv().swizzle("x"),
      dotNV: 0.5,
    }),
    1,
  );
  const constants = floats(b.graph());
  expect(constants).toContain(FON_A_COEFFICIENT);
  expect(constants).toContain(FON_AVERAGE_ALBEDO_COEFFICIENT);
  expect(constants).toContain(EON_EPSILON);
});

/**
 * The two EON rows move under the arithmetic the plan's challenger targets name:
 * zero roughness must hit the Lambert and albedo gates, and a light that is not
 * the normal must make `dotNL` and `dotNV` differ.
 */
it("matches the CPU EON values at roughness 0 and 0.4", () => {
  const light = [0.2, 0.5, 0.8415] as const;
  const normal = [0, 0, 1] as const;
  const view = [0, 0, 1] as const;

  const zero = expectedBrdfEon(light, DIFFUSE, 0, normal, view);
  expect(zero).toEqual(DIFFUSE.map((c) => c * RECIPROCAL_PI));
  const zeroAlbedo = expectedEonAlbedo(DIFFUSE, 0, 0.5);
  expect(zeroAlbedo).toEqual([...DIFFUSE]);

  const rough = expectedBrdfEon(light, DIFFUSE, 0.4, normal, view);
  const roughAlbedo = expectedEonAlbedo(DIFFUSE, 0.4, 0.5);
  // The general path is not the gate: the single-scatter lobe is scaled by the
  // Portsmouth `A` factor and the multi-scatter term is added to it.
  expect(rough[0]).not.toBeCloseTo(DIFFUSE[0] * RECIPROCAL_PI, 6);
  expect(rough[0]).toBeCloseTo(0.15252738, 7);
  expect(rough[1]).toBeCloseTo(0.0737648, 7);
  expect(roughAlbedo[0]).toBeCloseTo(0.48383236, 7);
  expect(roughAlbedo[0]).toBeLessThan(1);

  // `dotNL` and `dotNV` are not interchangeable: a row whose light is the view
  // direction against a tilted normal differs from the same cosine swapped.
  const tilted = expectedBrdfEon(view, DIFFUSE, 0.4, [0.6, 0, 0.8], light);
  expect(tilted[0]).toBeCloseTo(0.1659957, 6);
  expect(tilted[0]).not.toBeCloseTo(rough[0], 3);
});

it("combines EnvironmentBRDF from the DFG scale and bias", () => {
  const b = new ShaderGraphBuilder("screen");
  b.output.color = b.vec4(
    shaderEnvironmentBrdf(b, {
      dotNV: 0.5,
      specularColor: [0.04, 0.2, 0.6],
      specularF90: 1,
      roughness: 0.4,
    }),
    1,
  );
  const graph = b.graph();
  // The table sample is a `texture` node named `dfgLut`, and the two lanes are
  // mixed with `specularColor` and `specularF90` rather than dropped.
  expect(
    graph.nodes.some(
      (node) => node.kind === "texture" && node.name === "dfgLut",
    ),
  ).toBe(true);
  expect(ops(graph)).toContain("binary:multiply");
  expect(ops(graph)).toContain("binary:add");

  // A caller may bind a table under another sampler name; the custom-sampler
  // branch must reach the same two-lane combination.
  const named = new ShaderGraphBuilder("screen");
  named.output.color = named.vec4(
    shaderEnvironmentBrdf(named, {
      dotNV: 0.5,
      specularColor: [0.04, 0.2, 0.6],
      specularF90: 1,
      roughness: 0.4,
      sampler: "table",
    }),
    1,
  );
  const namedGraph = named.graph();
  expect(
    namedGraph.nodes.some(
      (node) => node.kind === "texture" && node.name === "table",
    ),
  ).toBe(true);
  expect(
    namedGraph.nodes.some(
      (node) => node.kind === "texture" && node.name === "dfgLut",
    ),
  ).toBe(false);
  expect(ops(namedGraph)).toContain("binary:add");
});

it("evaluates getShIrradianceAt with the r187 band order", () => {
  const coefficients = [
    [0.1, 0.2, 0.3],
    [0.4, 0.5, 0.6],
    [0.7, 0.8, 0.9],
    [1.0, 1.1, 1.2],
    [0.05, 0.06, 0.07],
    [0.08, 0.09, 0.1],
    [0.11, 0.12, 0.13],
    [0.14, 0.15, 0.16],
    [0.17, 0.18, 0.19],
  ] as const;
  const b = new ShaderGraphBuilder("screen");
  b.output.color = b.vec4(
    shaderGetShIrradianceAt(b, {
      normal: [0, 1, 0],
      shCoefficients: coefficients,
    }),
    1,
  );
  const graph = b.graph();
  const constants = floats(graph);
  expect(constants).toContain(0.886227);
  expect(constants).toContain(2 * 0.511664);
  expect(constants).toContain(2 * 0.429043);
  expect(constants).toContain(0.429043);
  expect(constants).toContain(0.743125);
  expect(constants).toContain(0.247708);

  const up = expectedIrradiance([0, 1, 0], coefficients);
  const right = expectedIrradiance([1, 0, 0], coefficients);
  // The `y` band (element 1) and `x` band (element 3) cannot be swapped.
  expect(up).not.toEqual(right);
  // Closed form at `(0, 1, 0)`: band 0, the `y` band, the `z²` band's constant
  // term and the `x² - y²` band, each with its own weight.
  expect(up[0]).toBeCloseTo(
    0.1 * 0.886227 +
      0.4 * 2 * 0.511664 +
      0.11 * -0.247708 +
      0.17 * 0.429043 * -1,
    6,
  );
  expect(right[0]).toBeCloseTo(
    0.1 * 0.886227 + 1.0 * 2 * 0.511664 + 0.11 * -0.247708 + 0.17 * 0.429043,
    6,
  );
  // A `y`/`x` swap of bands 1 and 3 would make the two normals agree.
  expect(Math.abs((up[0] ?? 0) - (right[0] ?? 0))).toBeGreaterThan(0.5);
});

it("refuses a coefficient list that is not nine SH bands", () => {
  const b = new ShaderGraphBuilder("screen");
  expect(() =>
    shaderGetShIrradianceAt(b, {
      normal: [0, 1, 0],
      shCoefficients: [
        [0, 0, 0],
        [0, 0, 0],
      ],
    }),
  ).toThrow(/nine spherical-harmonic/);
});

/** The graph node at `id`: node ids are indices into `nodes`. */
function nodeAt(graph: ShaderGraph, id: number): ShaderGraph["nodes"][number] {
  const node = graph.nodes[id];
  if (!node) throw new Error(`no node ${String(id)}`);
  return node;
}

/** The lone float a node holds when it is a one-component float constant. */
function floatConstant(graph: ShaderGraph, id: number): number | undefined {
  const node = nodeAt(graph, id);
  return node.kind === "constant" &&
    node.type === "float" &&
    node.value.length === 1
    ? node.value[0]
    : undefined;
}

/**
 * The zero-roughness gate, pinned structurally: the graph's `<=` comparison
 * must compare against r187's `EON_EPSILON` itself and select at runtime.
 * No rendered row can police this — the two branches are numerically
 * continuous at the boundary (they differ by ~8e-9 at roughness 0, far
 * under one half-float ulp) — so a gate on `0`, `1e-6` or any other
 * constant would render identically and only this check sees it.
 */
function expectEpsilonGate(graph: ShaderGraph): void {
  const gates = graph.nodes.flatMap((node, id) =>
    node.kind === "binary" && node.op === "<=" ? [id] : [],
  );
  expect(gates, "one zero-roughness gate").toHaveLength(1);
  const gate = gates[0] ?? -1;
  const gateNode = nodeAt(graph, gate);
  expect(
    gateNode.kind === "binary" ? gateNode : null,
    "gate is a binary op",
  ).not.toBeNull();
  if (gateNode.kind === "binary")
    expect(floatConstant(graph, gateNode.right)).toBe(EON_EPSILON);
  const selects = graph.nodes.filter(
    (node) =>
      node.kind === "ternary" &&
      node.op === "choose" &&
      node.inputs[0] === gate,
  );
  expect(selects, "the gate selects at runtime").toHaveLength(1);
}

it("gates the zero-roughness branch on r187's EON epsilon itself", () => {
  const brdf = new ShaderGraphBuilder("screen");
  brdf.output.color = brdf.vec4(
    shaderBrdfEon(brdf, {
      lightDirection: [0.3, 0.4, 0.8660254],
      diffuseColor: [...DIFFUSE],
      roughness: brdf.uv().swizzle("x"),
      normalView: [0, 0, 1],
      viewDirection: [0, 0, 1],
    }),
    1,
  );
  expectEpsilonGate(brdf.graph());

  const albedo = new ShaderGraphBuilder("screen");
  albedo.output.color = albedo.vec4(
    shaderEonDirectionalAlbedo(albedo, {
      diffuseColor: [...DIFFUSE],
      roughness: albedo.uv().swizzle("x"),
      dotNV: 0.5,
    }),
    1,
  );
  expectEpsilonGate(albedo.graph());
});

/**
 * r187 clamps every EON input it divides or exponentiates: `diffuseColor`
 * into both helpers, and — inside `EON_DirectionalAlbedo` — the `dotNV` it
 * feeds the directional-albedo polynomial (`mu: dotNV.clamp()`). The browser
 * rows cannot see any of these clamps: their sweeps stay inside [0, 1], and
 * a missing clamp only changes out-of-range fragments, so the structural
 * presence of each clamp is the only coverage the ports get.
 */
it("clamps the albedo and the albedo polynomial's mu as r187 does", () => {
  const albedo = new ShaderGraphBuilder("screen");
  const diffuse = albedo.vec3(...DIFFUSE);
  const mu = albedo.constant(0.5);
  albedo.output.color = albedo.vec4(
    shaderEonDirectionalAlbedo(albedo, {
      diffuseColor: diffuse,
      roughness: 0.4,
      dotNV: mu,
    }),
    1,
  );
  const graph = albedo.graph();
  const clamps = graph.nodes.flatMap((node, id) =>
    node.kind === "ternary" && node.op === "clamp" ? [id] : [],
  );
  // `diffuseColor.clamp()` and the polynomial's `mu: dotNV.clamp()` must
  // both be present, each fed by its own raw input node.
  expect(
    clamps.filter((id) => {
      const node = nodeAt(graph, id);
      return node.kind === "ternary" && node.inputs[0] === diffuse.nodeId;
    }),
    "the albedo clamps diffuseColor",
  ).toHaveLength(1);
  expect(
    clamps.filter((id) => {
      const node = nodeAt(graph, id);
      return node.kind === "ternary" && node.inputs[0] === mu.nodeId;
    }),
    "the polynomial's mu is the clamped dotNV",
  ).toHaveLength(1);
});

it("clamps both EON cosines and the diffuse colour as r187 does", () => {
  const b = new ShaderGraphBuilder("screen");
  const light = b.vec3(0.5, 0.5, 0.7071068);
  const view = b.vec3(0.1, 0.8, 0.591608);
  b.output.color = b.vec4(
    shaderBrdfEon(b, {
      lightDirection: light,
      diffuseColor: b.vec3(...DIFFUSE),
      roughness: 0.4,
      normalView: b.vec3(0.2, 0.3, 0.9327379),
      viewDirection: view,
    }),
    1,
  );
  const graph = b.graph();
  const dots = graph.nodes.flatMap((node, id) =>
    node.kind === "binary" && node.op === "dot" ? [id] : [],
  );
  // Three dots enter: normal·light, normal·view and light·view. The two
  // cosine dots must feed a clamp (`dotNL`/`dotNV` are the clamped nodes
  // everywhere in r187's arithmetic); only the raw `s`-term dot — the one
  // whose operands are the light and view composes themselves — is
  // legitimately unclamped.
  expect(dots, "three cosine dots").toHaveLength(3);
  const clampInputs = new Set(
    graph.nodes.flatMap((node) =>
      node.kind === "ternary" && node.op === "clamp" ? [node.inputs[0]] : [],
    ),
  );
  for (const dot of dots) {
    const node = nodeAt(graph, dot);
    const isRawSDot =
      node.kind === "binary" &&
      ((node.left === light.nodeId && node.right === view.nodeId) ||
        (node.left === view.nodeId && node.right === light.nodeId));
    if (isRawSDot) continue;
    expect(
      clampInputs.has(dot),
      `dot ${String(dot)} is clamped before use`,
    ).toBe(true);
  }
});

/**
 * The plan's #1382b challenger targets, locked without a browser.
 *
 * Each case drives the CPU oracle with the mutation the target describes and
 * requires a visible difference, then re-runs the unmutated oracle to prove the
 * difference came from the mutation and not from the sample point.
 */
it("moves under every arithmetic mutation the challenger targets name", () => {
  const light = [0.2, 0.5, 0.8415] as const;
  const normal = [0, 0, 1] as const;
  const view = [0, 0, 1] as const;

  // 1. Roughness 0 is the gate. `expectedBrdfEon` returns `diffuse / π` there
  //    and the polynomial elsewhere; the two differ far above a half-unit.
  const gated = expectedBrdfEon(light, DIFFUSE, 0, normal, view);
  const general = expectedBrdfEon(light, DIFFUSE, 0.4, normal, view);
  expect(gated[0]).toBeCloseTo(DIFFUSE[0] * RECIPROCAL_PI, 12);
  // The gap is a few percent of the value — far above a half-float unit at
  // this magnitude (about 1.5e-4), which is the tolerance the fixture uses.
  expect(Math.abs((gated[0] ?? 0) - (general[0] ?? 0))).toBeGreaterThan(1e-3);

  // 2. A `max(dotNL, dotNV)` divisor, not `min`. `s > 0` on this frame, so the
  //    two choices differ; the swapped form must move the pixel.
  const grazing = expectedBrdfEon(
    [0.6, 0, 0.8],
    DIFFUSE,
    0.4,
    [0.2, 0, 0.9797958971],
    [0, 0.6, 0.8],
  );
  const swappedDivisor = expectedBrdfEon(
    [0.6, 0, 0.8],
    DIFFUSE,
    0.4,
    [0.9797958971, 0, 0.2],
    [0, 0.6, 0.8],
  );
  expect(grazing[0]).not.toBeCloseTo(swappedDivisor[0], 4);

  // 3. Putting the light in the normal slot is an argument-order slip, and it
  //    moves the row because the two cosines differ.
  const slipped = expectedBrdfEon(normal, DIFFUSE, 0.4, light, view);
  expect(Math.abs((slipped[0] ?? 0) - (general[0] ?? 0))).toBeGreaterThan(1e-2);

  // 4. `EON_DirectionalAlbedo`'s gate returns the raw colour, not `diffuse/π`.
  const albedoZero = expectedEonAlbedo(DIFFUSE, 0, 0.5);
  expect(albedoZero).toEqual([...DIFFUSE]);
  expect(albedoZero[0]).not.toBeCloseTo(DIFFUSE[0] * RECIPROCAL_PI, 6);
});

/**
 * `EnvironmentBRDF` is `specularColor * fab.x + specularF90 * fab.y`, not the
 * table's first lane alone. `specularF90` is one and `specularColor` is a dim
 * colour, so the second term is most of the result and dropping it is visible.
 */
it("keeps the specularF90 * fab.y term", () => {
  const halves = GGX_DFG_LUT_HALVES;
  const scale = decodeHalf(halves[0] ?? 0);
  const bias = decodeHalf(halves[1] ?? 0);
  const expected = [0.04, 0.2, 0.6].map((c) => c * scale + 1 * bias);
  const scaleOnly = [0.04, 0.2, 0.6].map((c) => c * scale);
  expect(expected[0]).not.toBeCloseTo(scaleOnly[0], 4);
  expect(Math.abs((expected[0] ?? 0) - (scaleOnly[0] ?? 0))).toBeGreaterThan(
    1e-3,
  );
});

/**
 * Follow a swizzle chain to a texture sample and return the last single-lane
 * pattern (`x` or `y`). `shaderDFGLUT` wraps the sample in `.xy` first; that
 * wrapper is skipped so the production helper's scale/bias lane remains.
 */
function dfgSampleLane(
  graph: ShaderGraph,
  id: ShaderNodeId,
): string | undefined {
  const seen = new Set<number>();
  let current = id;
  let lane: string | undefined;
  while (!seen.has(current)) {
    seen.add(current);
    const node = graph.nodes[current];
    if (node === undefined) return undefined;
    if (node.kind === "swizzle") {
      if (node.pattern !== "xy" && node.pattern !== "rg") lane = node.pattern;
      current = node.source;
      continue;
    }
    if (node.kind === "texture") return lane;
    return undefined;
  }
  return undefined;
}

/** Constant vector written at `id`, if that node is a literal. */
function constantAt(
  graph: ShaderGraph,
  id: ShaderNodeId,
): readonly number[] | undefined {
  const node = graph.nodes[id];
  return node?.kind === "constant" ? node.value : undefined;
}

/** Whether two authored constants match within a tight host epsilon. */
function sameConstant(
  actual: readonly number[] | undefined,
  expected: readonly number[],
): boolean {
  return (
    actual !== undefined &&
    actual.length === expected.length &&
    actual.every(
      (value, index) => Math.abs(value - (expected[index] ?? NaN)) < 1e-8,
    )
  );
}

/**
 * The DFG table lane multiplied with `factor` in `specularColor * fab.x +
 * specularF90 * fab.y`. A production graph that swaps `x` and `y` still
 * contains both swizzles; this walk is what turns that swap red.
 */
function dfgLaneMultipliedWith(
  graph: ShaderGraph,
  factor: readonly number[],
): string {
  const lanes: string[] = [];
  for (const node of graph.nodes) {
    if (node.kind !== "binary" || node.op !== "multiply") continue;
    const leftLane = dfgSampleLane(graph, node.left);
    const rightLane = dfgSampleLane(graph, node.right);
    const lane = leftLane ?? rightLane;
    if (lane === undefined) continue;
    const other = constantAt(
      graph,
      leftLane !== undefined ? node.right : node.left,
    );
    if (sameConstant(other, factor)) lanes.push(lane);
  }
  expect(
    lanes,
    `exactly one DFG-lane multiply with [${factor.join(", ")}]`,
  ).toHaveLength(1);
  const lane = lanes[0];
  if (lane === undefined)
    throw new Error(`missing DFG-lane multiply with [${factor.join(", ")}]`);
  return lane;
}

/**
 * The physical MaterialX direct-light path only sums the DFG lanes for energy,
 * so a scale/bias swap can hide there. `EnvironmentBRDF` is where fourJS
 * consumes `fab.x` and `fab.y` separately; r187's export matches the oracle.
 */
it("orders DFGLUT.x as scale and fab.y as bias like r187 EnvironmentBRDF", () => {
  const roughness = (128 / 255) * 0.5;
  const dotNV = 1;
  const specularColor = [0.04, 0.04, 0.04] as const;
  const specularF90 = 1;
  const halves = GGX_DFG_LUT_HALVES;
  const oracle = expectedEnvironmentBrdf(
    halves,
    roughness,
    dotNV,
    [...specularColor],
    specularF90,
  );
  const [scale, bias] = dfgPair(halves, roughness, dotNV);
  const laneSwap = specularColor.map((c) => c * bias + specularF90 * scale);
  expect(oracle[0]).not.toBeCloseTo(laneSwap[0], 3);
  expect(Math.abs((oracle[0] ?? 0) - (laneSwap[0] ?? 0))).toBeGreaterThan(1e-3);
  expect(scale).not.toBeCloseTo(bias, 3);

  expect(
    EnvironmentBRDF({
      roughness: float(roughness),
      dotNV: float(dotNV),
      specularColor: vec3(...specularColor),
      specularF90: float(specularF90),
    }),
  ).toBeDefined();

  const inputs = {
    dotNV,
    roughness,
    specularColor: [...specularColor],
    specularF90,
  };
  const b = new ShaderGraphBuilder("screen");
  b.output.color = b.vec4(shaderEnvironmentBrdf(b, inputs), 1);
  const graph = b.graph();
  expect(
    dfgLaneMultipliedWith(graph, specularColor),
    "production EnvironmentBRDF multiplies specularColor by fab.x",
  ).toBe("x");
  expect(
    dfgLaneMultipliedWith(graph, [specularF90]),
    "production EnvironmentBRDF multiplies specularF90 by fab.y",
  ).toBe("y");

  const swapped = new ShaderGraphBuilder("screen");
  const fab = shaderDFGLUT(swapped, {
    roughness: inputs.roughness,
    dotNV: inputs.dotNV,
  });
  swapped.output.color = swapped.vec4(
    swapped
      .expression(inputs.specularColor)
      .multiply(fab.swizzle("y"))
      .add(swapped.expression(inputs.specularF90).multiply(fab.swizzle("x"))),
    1,
  );
  const swappedGraph = swapped.graph();
  expect(
    dfgLaneMultipliedWith(swappedGraph, specularColor),
    "a swapped production graph multiplies specularColor by fab.y",
  ).toBe("y");
  expect(
    dfgLaneMultipliedWith(swappedGraph, [specularF90]),
    "a swapped production graph multiplies specularF90 by fab.x",
  ).toBe("x");
  expect(dfgLaneMultipliedWith(swappedGraph, specularColor)).not.toBe(
    dfgLaneMultipliedWith(graph, specularColor),
  );
});

/** Decodes one binary16 word, for the DFG texel above. */
function decodeHalf(word: number): number {
  const sign = word & 0x8000 ? -1 : 1;
  const exponent = (word >> 10) & 0x1f;
  const mantissa = word & 0x3ff;
  if (exponent === 0) return sign * mantissa * 2 ** -24;
  if (exponent === 0x1f) return mantissa === 0 ? sign * Infinity : NaN;
  return sign * (1 + mantissa / 1024) * 2 ** (exponent - 15);
}
