import { expect, it } from "vitest";
import { createTriangleBlurEffect } from "../src/index.js";
it("shares blur graphs and retains independent axes for each pass", () => {
  const delta: [number, number] = [0, 0.2];
  const vertical = createTriangleBlurEffect(delta);
  delta[1] = 0;
  expect(vertical.uniforms).toEqual({ delta: [0, 0.2] });
  expect(vertical.graph).toBe(createTriangleBlurEffect().graph);
  expect(() => createTriangleBlurEffect([0, NaN])).toThrow();
});

/**
 * The r187 `rand()` hash TriangleBlurShader jitters its taps with —
 * `common.glsl.js` prints `fract(sin(mod(dot(uv, vec2(12.9898, 78.233)), PI)) *
 * 43758.5453)`, the **same** `mod(π)` fold this graph builds. Pinning the
 * chain here keeps the jitter aligned with r187's own hash formula: a changed
 * constant, a dropped fold or a reordering that alters the hashed value would
 * drift the tap offsets away from r187's on every backend whose `sin` agrees
 * with the CPU's to the bits that matter.
 */
it("hashes the tap offset exactly like r187's rand()", () => {
  const { graph } = createTriangleBlurEffect([0.25, 0]);
  const nodes = graph.nodes;
  const at = (id: number) => nodes[id];
  const isConst = (id: number, value: number) => {
    const node = at(id);
    return (
      node.kind === "constant" &&
      node.value.length === 1 &&
      node.value[0] === value
    );
  };
  // The folded-sine chain: dot(uv, (12.9898, 78.233)) → mod(·, π) → sin →
  // × 43758.5453 → fract → − 0.5.
  const hash = nodes.findIndex(
    (node) => node.kind === "binary" && node.op === "dot" && node.left === 0,
  );
  expect(hash, "the hash dots uv with r187's constants").toBeGreaterThan(0);
  const dotNode = at(hash) as Extract<
    (typeof nodes)[number],
    { kind: "binary" }
  >;
  const dotRight = at(dotNode.right);
  expect(
    dotRight.kind === "constant" && dotRight.value.join(),
    "the dot's second operand is (12.9898, 78.233)",
  ).toBe("12.9898,78.233");
  const mod = nodes.findIndex(
    (node) =>
      node.kind === "binary" &&
      node.op === "mod" &&
      node.left === hash &&
      isConst(node.right, Math.PI),
  );
  expect(
    mod,
    "the sine argument folds mod π, as r187's rand() does",
  ).toBeGreaterThan(hash);
  const sin = nodes.findIndex(
    (node) => node.kind === "unary" && node.op === "sin" && node.source === mod,
  );
  expect(sin, "the folded argument is hashed with sin").toBeGreaterThan(mod);
  const scale = nodes.findIndex(
    (node) =>
      node.kind === "binary" &&
      node.op === "multiply" &&
      node.left === sin &&
      isConst(node.right, 43758.5453),
  );
  expect(scale, "the sine is scaled by 43758.5453").toBeGreaterThan(sin);
  const fract = nodes.findIndex(
    (node) =>
      node.kind === "unary" && node.op === "fract" && node.source === scale,
  );
  expect(fract, "the hash is fractured").toBeGreaterThan(scale);
  const offset = nodes.findIndex(
    (node) =>
      node.kind === "binary" &&
      node.op === "subtract" &&
      node.left === fract &&
      isConst(node.right, 0.5),
  );
  expect(
    offset,
    "the fract lands on r187's (t + rand − 0.5) form",
  ).toBeGreaterThan(fract);

  // Twenty-one taps, t = −10 … 10: fraction = (offset + t) / 10, the tap
  // samples `uv + delta * fraction`, and the weight `1 − |fraction|` is shared
  // by the colour and total accumulators.
  const taps = nodes.filter(
    (node) => node.kind === "texture" && node.name === "source",
  );
  expect(taps.length, "the 21-tap pyramid samples the source").toBe(21);
  for (let t = -10; t <= 10; t++) {
    const add = nodes.findIndex(
      (node) =>
        node.kind === "binary" &&
        node.op === "add" &&
        node.left === offset &&
        isConst(node.right, t),
    );
    expect(add, `tap ${String(t)} adds t to the offset`).toBeGreaterThan(
      offset,
    );
    const divide = nodes.findIndex(
      (node) =>
        node.kind === "binary" &&
        node.op === "divide" &&
        node.left === add &&
        isConst(node.right, 10),
    );
    expect(divide, `tap ${String(t)} divides by ITERATIONS`).toBeGreaterThan(
      add,
    );
    const displaced = nodes.findIndex(
      (node) =>
        node.kind === "binary" &&
        node.op === "multiply" &&
        node.left === 1 &&
        node.right === divide,
    );
    expect(displaced, `tap ${String(t)} scales the delta`).toBeGreaterThan(
      divide,
    );
    const tapUv = nodes.findIndex(
      (node) =>
        node.kind === "binary" &&
        node.op === "add" &&
        node.left === 0 &&
        node.right === displaced,
    );
    const sample = nodes.findIndex(
      (node) =>
        node.kind === "texture" && node.name === "source" && node.uv === tapUv,
    );
    expect(sample, `tap ${String(t)} samples the displaced uv`).toBeGreaterThan(
      tapUv,
    );
    const abs = nodes.findIndex(
      (node) =>
        node.kind === "unary" && node.op === "abs" && node.source === divide,
    );
    const weight = nodes.findIndex(
      (node) =>
        node.kind === "binary" &&
        node.op === "subtract" &&
        isConst(node.left, 1) &&
        node.right === abs,
    );
    const weighted = nodes.findIndex(
      (node) =>
        node.kind === "binary" &&
        node.op === "multiply" &&
        ((node.left === sample && node.right === weight) ||
          (node.left === weight && node.right === sample)),
    );
    expect(
      weighted,
      `tap ${String(t)} weights its sample triangularly`,
    ).toBeGreaterThan(sample);
    // The same weight node must feed the total accumulator, so the division
    // normalises by the weights actually applied.
    const accumulate = nodes.findIndex(
      (node) =>
        (node.kind === "binary" &&
          node.op === "add" &&
          node.right === weight) ||
        (node.kind === "unary" && node.source === weight),
    );
    expect(
      accumulate,
      `tap ${String(t)}'s weight reaches the normaliser`,
    ).toBeGreaterThan(weight);
  }
  // The output divides the accumulated colour by the accumulated total.
  const colorNode = at(graph.color);
  expect(
    colorNode.kind === "binary" && colorNode.op === "divide",
    "the blur output divides colour by the weight total",
  ).toBe(true);
});
