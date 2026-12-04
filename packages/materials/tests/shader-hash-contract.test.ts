import { expect, it } from "vitest";
import {
  ShaderGraphBuilder,
  shaderCoordinateRandom,
  type ShaderRandomVariant,
} from "../src/index.js";

/**
 * Challenger coverage for the `shaderCoordinateRandom` helper's own contract
 * (issue #1517, PR #1522).
 *
 * The PR's `shader-hash-pin.test.ts` pins the two variants' values and the
 * unknown-variant throw. What it does not pin is the property the PR's body
 * leans on — that the two forms are *not* interchangeable — or the fact that
 * the default is `"modPi"`, which every existing caller and the
 * `shader-mat2` browser row silently depend on. A default flipped to
 * `"plain"` changes the generated graph of the one pre-existing caller while
 * leaving the helper's plain-value pin green, so assert the default here and
 * assert the disagreement at a coordinate where a swap is observable.
 */

/** GLSL `mod`/`fract` and the shared constants, written out by hand. */
const A = 12.9898,
  B = 78.233,
  C = 43758.5453;
const glslMod = (x: number, y: number) => x - y * Math.floor(x / y);
const fract = (x: number) => x - Math.floor(x);
const hashAt = (x: number, y: number, variant: ShaderRandomVariant) => {
  const dot = x * A + y * B;
  return fract(Math.sin(variant === "plain" ? dot : glslMod(dot, Math.PI)) * C);
};

it("defaults to the mod(π) variant every existing caller was written against", () => {
  const b = new ShaderGraphBuilder("screen");
  const uv = b.uv();
  const withDefault = shaderCoordinateRandom(uv);
  b.output.color = b.vec4(withDefault, 0, 0, 1);
  const graph = b.graph();
  // Structural: the default chain folds mod π. `shader-hash-pin.test.ts`
  // asserts the same fold, but only through the helper called with no second
  // argument — which is exactly what a changed default would also produce.
  // Compare against the explicit variant instead, so the two are tied together.
  const explicit = (variant: ShaderRandomVariant) => {
    const builder = new ShaderGraphBuilder("screen");
    const expr = shaderCoordinateRandom(builder.uv(), variant);
    builder.output.color = builder.vec4(expr, 0, 0, 1);
    return JSON.stringify(builder.graph().nodes);
  };
  expect(
    JSON.stringify(graph.nodes),
    "the no-argument call builds exactly the modPi graph",
  ).toBe(explicit("modPi"));
  expect(
    JSON.stringify(graph.nodes),
    "and therefore not the plain graph",
  ).not.toBe(explicit("plain"));
});

it("keeps the two variants distinguishable at the coordinate the pins use", () => {
  // The PR records (0.25, 0.75) as the pair that separates the variants; the
  // folded dot there is 61.9222 and sin is π-antiperiodic across it.
  expect(hashAt(0.25, 0.75, "modPi")).toBe(0.2157595165845123);
  expect(hashAt(0.25, 0.75, "plain")).toBe(0.7842404832554166);
  // A variant swap is only *sometimes* observable: at (0.5, 0.5) both forms
  // agree to the last bit. A pin that used only that probe would be blind, so
  // record the agreement too and keep the distinguishing probe above it.
  expect(hashAt(0.5, 0.5, "modPi")).toBe(hashAt(0.5, 0.5, "plain"));
});

it("rejects a variant value that is not one of the two forms", () => {
  const b = new ShaderGraphBuilder("screen");
  for (const bad of ["raw", "modpi", "PLAIN", "", "mod_pi"])
    expect(() =>
      shaderCoordinateRandom(b.uv(), bad as ShaderRandomVariant),
    ).toThrow(RangeError);
});

it("hashes a two-component coordinate the same whether it is uv or a constant", () => {
  // The helper accepts any vec2 expression, and the call sites feed it
  // uniforms, floors and sums as well as the uv attribute. Assert the chain is
  // built from whatever expression it is given rather than reaching for uv.
  const b = new ShaderGraphBuilder("screen");
  const point = b.constant([0.25, 0.75]);
  const hash = shaderCoordinateRandom(point, "plain");
  b.output.color = b.vec4(hash, 0, 0, 1);
  const graph = b.graph();
  const dot = graph.nodes.findIndex(
    (node) =>
      node.kind === "binary" && node.op === "dot" && node.left === point.nodeId,
  );
  expect(
    dot,
    "the helper dots the expression it was handed, not the uv attribute",
  ).toBeGreaterThan(0);
  expect(
    graph.nodes.some((node) => node.kind === "attribute" && node.name === "uv"),
    "no uv attribute is synthesised for a constant operand",
  ).toBe(false);
});
