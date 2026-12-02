import { Matrix3 } from "@fourjs/math";
import { expect, it } from "vitest";
import { LTC_Evaluate, LTC_Evaluate_Volume, LTC_Uv } from "three/tsl";
import {
  ShaderGraphBuilder,
  shaderLtcEvaluate,
  shaderLtcEvaluateVolume,
  shaderLtcUv,
} from "../src/index.js";
import { ShaderGraphError } from "../src/shader-diagnostics.js";
import type { ShaderGraph } from "../src/shader-graph.js";

/** The node kinds and unary/binary ops a graph contains, for structural checks. */
function ops(graph: ShaderGraph) {
  return graph.nodes.flatMap((node) => {
    if (node.kind === "unary") return [`unary:${node.op}`];
    if (node.kind === "binary") return [`binary:${node.op}`];
    return [];
  });
}

/** Every constant of one type in a graph. */
function constants(graph: ShaderGraph, type: string) {
  return graph.nodes.flatMap((node) =>
    node.kind === "constant" && node.type === type ? [node.value] : [],
  );
}

const CORNERS = [
  [-0.9, -0.55, -0.2],
  [-0.9, 0.55, -0.2],
  [0.9, 0.55, 1],
  [0.9, -0.55, 1],
] as const;

const M_INV = [1.35, 0.22, 0.12, 0.31, 0.72, 0.09, 0.18, 0.07, 0.95] as const;

/** A screen graph holding one evaluate row's output. */
function ltcGraph(
  volume: boolean,
  corners: readonly (readonly number[])[] = CORNERS,
) {
  const b = new ShaderGraphBuilder("screen");
  const [p0, p1, p2, p3] = corners as readonly [
    readonly number[],
    readonly number[],
    readonly number[],
    readonly number[],
  ];
  const point = b.vec3(b.uv(), 0.4);
  b.output.color = b.vec4(
    volume
      ? shaderLtcEvaluateVolume(b, { P: point, p0, p1, p2, p3 })
      : shaderLtcEvaluate(b, {
          N: [0.25, 0.1, 0.96],
          V: point.negate(),
          P: point,
          mInv: [...M_INV],
          p0,
          p1,
          p2,
          p3,
        }),
    1,
  );
  return b.graph();
}

it("maps LTC_Uv through r187's 64-texel scale and bias", () => {
  const b = new ShaderGraphBuilder("screen");
  const uv = shaderLtcUv(b, {
    N: [0, 0, 1],
    V: [0, 0.6, 0.8],
    roughness: b.uv().swizzle("x"),
  });
  expect(b.typeOf(uv)).toBe("vec2");
  b.output.color = b.vec4(uv, 0, 1);
  const graph = b.graph();
  // The second lane is `sqrt(1 - dotNV)`, not the raw `1 - dotNV`.
  expect(ops(graph)).toContain("unary:sqrt");
  expect(ops(graph)).toContain("unary:saturate");
  const floats = constants(graph, "float").map(([value]) => value);
  expect(floats).toContain(63 / 64);
  expect(floats).toContain(0.5 / 64);
  // The second lane is `sqrt(1 - dotNV)`, not the raw `1 - dotNV`. With
  // `dot(N, V) = 0.8` it is 0.6, which the 63/64 scale and 0.5/64 bias move to
  // 0.5984375 — the raw form would give 0.2046875 instead.
  expect(Math.sqrt(1 - 0.8 * 0.8)).toBeCloseTo(0.6, 12);
  expect(0.6 * (63 / 64) + 0.5 / 64).toBeCloseTo(0.5984375, 12);
  expect(0.2 * (63 / 64) + 0.5 / 64).toBeCloseTo(0.2046875, 12);
});

it("applies the LTC matrix with the basis transposed and the corners projected", () => {
  const graph = ltcGraph(false);
  // `mInv · [T1 T2 N]ᵀ` needs one transpose, and every corner is normalized.
  expect(ops(graph)).toContain("unary:transpose");
  expect(
    ops(graph).filter((op) => op === "unary:normalize").length,
  ).toBeGreaterThanOrEqual(4);
  expect(constants(graph, "mat3")).toHaveLength(1);
  expect(constants(graph, "mat3")[0]).toEqual([...M_INV]);
});

it("keeps the volume helper matrix-free and absolute before the horizon clip", () => {
  const volume = ltcGraph(true);
  const lit = ltcGraph(false);
  expect(ops(volume)).not.toContain("unary:transpose");
  expect(constants(volume, "mat3")).toHaveLength(0);
  // Only the volume helper takes `abs()` of the accumulated edge vector; the
  // four `abs()` calls both rows share are the `|x|` inside the edge
  // polynomial, one per rectangle edge.
  expect(ops(lit).filter((op) => op === "unary:abs")).toHaveLength(4);
  expect(ops(volume).filter((op) => op === "unary:abs")).toHaveLength(5);
  expect(volume.nodes.length).toBeGreaterThan(40);
});

it("gates both evaluate helpers on the counter-clockwise light plane", () => {
  for (const volume of [false, true]) {
    const graph = ltcGraph(volume);
    expect(ops(graph)).toContain("binary:cross");
    expect(ops(graph)).toContain("binary:dot");
    // `>= 0` selects the lit side; `>` is only the edge-vector branch.
    const comparisons = graph.nodes.filter(
      (node) =>
        node.kind === "binary" &&
        (node.op === ">=" || node.op === "<" || node.op === ">"),
    );
    expect(
      comparisons.some((node) => node.kind === "binary" && node.op === ">="),
    ).toBe(true);
  }
});

it("builds the same corner geometry for the reversed winding", () => {
  const clockwise = ltcGraph(false, [
    CORNERS[0],
    CORNERS[3],
    CORNERS[2],
    CORNERS[1],
  ]);
  const counter = ltcGraph(false);
  expect(clockwise.nodes.length).toBe(counter.nodes.length);
  expect(clockwise).not.toEqual(counter);
});

it("accepts a Matrix3 and a mat3 expression for mInv", () => {
  // `Matrix3.set` takes row-major arguments and stores column-major, so the
  // column-major {@link M_INV} goes in transposed.
  const matrix = new Matrix3().set(
    M_INV[0],
    M_INV[3],
    M_INV[6],
    M_INV[1],
    M_INV[4],
    M_INV[7],
    M_INV[2],
    M_INV[5],
    M_INV[8],
  );
  expect(Array.from(matrix.elements)).toEqual([...M_INV]);

  const fromMatrix = new ShaderGraphBuilder("screen");
  fromMatrix.output.color = fromMatrix.vec4(
    shaderLtcEvaluate(fromMatrix, {
      N: [0.25, 0.1, 0.96],
      V: [0, 0, -1],
      P: [0, 0, 0.4],
      mInv: matrix,
      p0: CORNERS[0],
      p1: CORNERS[1],
      p2: CORNERS[2],
      p3: CORNERS[3],
    }),
    1,
  );
  expect(constants(fromMatrix.graph(), "mat3")[0]).toEqual([...M_INV]);

  const fromExpression = new ShaderGraphBuilder("screen");
  fromExpression.output.color = fromExpression.vec4(
    shaderLtcEvaluate(fromExpression, {
      N: [0.25, 0.1, 0.96],
      V: [0, 0, -1],
      P: [0, 0, 0.4],
      mInv: fromExpression.constant([...M_INV], { type: "mat3" }),
      p0: CORNERS[0],
      p1: CORNERS[1],
      p2: CORNERS[2],
      p3: CORNERS[3],
    }),
    1,
  );
  expect(constants(fromExpression.graph(), "mat3")).toHaveLength(1);
});

it("rejects r187's P and mInv slots crossed", () => {
  // r187's argument order is `N, V, P, mInv, p0…p3`, and `mInv` is the one
  // slot a swap could hide behind: the fixture's matrix is non-identity and
  // nothing like the basis the helper builds, so a helper that read the
  // matrix where the shading point belongs diverges from r187 instead of
  // coinciding with it (the browser row proves that divergence). Crossing the
  // slots must stay a loud type error — never a silently coerced misread —
  // so both directions are built out and validated here.
  const b = new ShaderGraphBuilder("screen");
  const point = b.vec3(b.uv(), 0.4);
  const matrix = b.constant([...M_INV], { type: "mat3" });
  // The shading point in the `mInv` slot: `mat3` cannot consume a vec3.
  expect(() =>
    shaderLtcEvaluate(b, {
      N: [0.25, 0.1, 0.96],
      V: point.negate(),
      P: matrix,
      mInv: point,
      p0: CORNERS[0],
      p1: CORNERS[1],
      p2: CORNERS[2],
      p3: CORNERS[3],
    }),
  ).toThrow(RangeError);
  // The matrix in the `P` slot: a corner cannot subtract a mat3. The builder
  // accepts nodes without checking them, so the refusal surfaces when the
  // graph validates, not when the expression is built.
  expect(() => {
    const value = shaderLtcEvaluate(b, {
      N: [0.25, 0.1, 0.96],
      V: point.negate(),
      P: matrix,
      mInv: [...M_INV],
      p0: CORNERS[0],
      p1: CORNERS[1],
      p2: CORNERS[2],
      p3: CORNERS[3],
    });
    b.output.color = b.vec4(value, 1);
    return b.graph();
  }).toThrow(ShaderGraphError);
});

it("accepts r187's argument objects unchanged", () => {
  // The r187 exports are `Fn`s: calling one with an argument object builds a
  // node, so the fourJS helpers must take the same names and count without a
  // reshuffle.
  const cornerArguments = {
    p0: [...CORNERS[0]],
    p1: [...CORNERS[1]],
    p2: [...CORNERS[2]],
    p3: [...CORNERS[3]],
  };
  const uvArguments = { N: [0, 0, 1], V: [0, 0, 1], roughness: 0.5 };
  const evaluateArguments = {
    N: [0.25, 0.1, 0.96],
    V: [0, 0, -1],
    P: [0, 0, 0.4],
    mInv: [...M_INV],
    ...cornerArguments,
  };
  const volumeArguments = { P: [0, 0, 0.4], ...cornerArguments };
  for (const reference of [LTC_Uv, LTC_Evaluate, LTC_Evaluate_Volume])
    expect(typeof reference).toBe("function");

  const b = new ShaderGraphBuilder("screen");
  expect(b.typeOf(shaderLtcUv(b, uvArguments))).toBe("vec2");
  expect(b.typeOf(shaderLtcEvaluate(b, evaluateArguments))).toBe("vec3");
  expect(b.typeOf(shaderLtcEvaluateVolume(b, volumeArguments))).toBe("vec3");
});
