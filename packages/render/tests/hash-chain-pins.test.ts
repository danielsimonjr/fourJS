import { expect, it } from "vitest";
import { createTriangleBlurEffect } from "../src/triangle-blur.js";
import { createRgbHalftonePasses } from "../src/rgb-halftone.js";
import { RenderTarget } from "../src/render-target.js";
import { createOpticalBokehPass } from "../src/optical-bokeh.js";
import { createScalableObscurancePasses } from "../src/scalable-obscurance.js";
import { FilmPass } from "../src/dot-film.js";
import { GlitchPass } from "../src/glitch-pass.js";
import { PerspectiveCamera } from "@fourjs/scene";
import { evaluate, hashChains } from "./hash-chain-evaluator.js";

/**
 * Challenger pins for #1517 (PR #1522).
 *
 * `hash-pins.test.ts` pins each call site's hash **operator**: the `dot`
 * constants, the `mod(π)` fold or its absence, `× 43758.5453` and `fract`. It
 * evaluates that chain with the probe bound at the `dot` node's left input
 * (`hashValue` → `new Map([[dot.left, probe]])`), which leaves the operand
 * expression unevaluated. Anything upstream of the dot — `q.floor()`,
 * `uv + seed`, `fract(uv + time)`, `uv + (0.4, 0.6)`, the glitch `coords`
 * product — can change without moving a single pinned number.
 *
 * This file evaluates each chain **from the graph's leaves** with the pass's
 * own uniform values, against literals captured from the pre-refactor inline
 * code on `main` (the same 6ebcc58b6 base the PR branched from), and adds the
 * two structural facts the operand side needs:
 *
 * 1. each of the seven call sites hashes *its own* input, not a shared one —
 *    proven by requiring the five halftone corner chains to differ; and
 * 2. each call site's variant matches the `rand()` its r187 module really
 *    uses, read from the pinned `three@0.187.0` sources.
 *
 * No tolerance anywhere: `toBe` on float64, as the PR's own pins do.
 */

const HALFTONE_SIZE: readonly [number, number] = [24, 16];
const HALFTONE_SCREEN: readonly [number, number, number] = [
  6,
  Math.PI / 12,
  0.7,
];
const PROBES: readonly (readonly [number, number])[] = [
  [0.31, 0.67],
  [0.73, 0.22],
];

function halftoneGraph() {
  const source = new RenderTarget({ width: 24, height: 16 });
  const scratch: [RenderTarget, RenderTarget] = [
    new RenderTarget({ width: 24, height: 16 }),
    new RenderTarget({ width: 24, height: 16 }),
  ];
  const [pass] = createRgbHalftonePasses({
    source,
    scratch,
    radius: HALFTONE_SCREEN[0],
    scatter: HALFTONE_SCREEN[2],
    rotations: [HALFTONE_SCREEN[1], Math.PI / 6, Math.PI / 4],
  });
  if (pass.effect.kind !== "graph") throw new Error("expected a graph effect");
  return pass.effect.graph;
}

it("triangle-blur hashes the plain uv in the mod(π) variant at whole-chain values", () => {
  const graph = createTriangleBlurEffect([0.25, 0]).graph;
  const chains = hashChains(graph);
  expect(chains.length, "one hash chain jitters the taps").toBe(1);
  const [chain] = chains;
  expect(chain.folded, "triangle-blur folds mod π, like r187 rand()").toBe(
    true,
  );
  // The chain's input is the raw interpolated uv — no scale, no offset.
  expect(
    graph.nodes[chain.operand].kind,
    "the operand is the uv attribute",
  ).toBe("attribute");
  const values = PROBES.map((uv) =>
    evaluate(graph, chain.fract, { "attr:uv": uv }),
  );
  expect(values).toEqual([0.5304454257257021, 0.47668507155322004]);
});

it("optical-bokeh hashes uv and uv+(0.4,0.6) — two different operands", () => {
  const source = new RenderTarget({ width: 16, height: 8, depthTexture: true });
  const pass = createOpticalBokehPass({
    source,
    camera: new PerspectiveCamera(),
  });
  if (pass.effect.kind !== "graph") throw new Error("expected a graph effect");
  const graph = pass.effect.graph;
  const chains = hashChains(graph);
  expect(chains.length, "the dither hashes two sample offsets").toBe(2);
  for (const chain of chains)
    expect(chain.folded, "optical-bokeh folds mod π, like r187 rand()").toBe(
      true,
    );
  // The second dither really hashes uv + (0.4, 0.6). r187 `BokehShader2.js`
  // line 314 is `rand(vUv.xy + vec2(0.4, 0.6)) * dithering * blur`; if that
  // offset moved, both engines would still agree with each other but not with
  // r187, and no pinned hash value in `hash-pins.test.ts` would notice.
  const [first, second] = chains;
  const plain = evaluate(graph, first.fract, { "attr:uv": [0.31, 0.67] });
  expect(evaluate(graph, second.fract, { "attr:uv": [0.31, 0.67] })).toBe(
    0.02453971325303428,
  );
  // The same probe through the offset chain equals the first chain evaluated
  // at the offset uv — that is what makes the pair provably distinct operands.
  expect(evaluate(graph, second.fract, { "attr:uv": [0.31, 0.67] })).toBe(
    evaluate(graph, first.fract, { "attr:uv": [0.71, 1.27] }),
  );
  expect(
    second.operand,
    "the two chains do not share an operand node",
  ).not.toBe(first.operand);
  expect(plain).toBe(0.5304454257257021);
  expect(
    PROBES.map((uv) => evaluate(graph, second.fract, { "attr:uv": uv })),
  ).toEqual([0.02453971325303428, 0.014008379152073758]);
});

it("scalable-obscurance hashes uv + seed in the mod(π) variant", () => {
  const source = new RenderTarget({ width: 16, height: 8, depthTexture: true });
  const a = new RenderTarget({ width: 16, height: 8 });
  const b = new RenderTarget({ width: 16, height: 8 });
  const target = new RenderTarget({ width: 16, height: 8 });
  const [raw] = createScalableObscurancePasses({
    source,
    camera: new PerspectiveCamera({ far: 20 }),
    target,
    scratch: [a, b] as const,
  });
  if (raw.effect.kind !== "graph") throw new Error("expected a graph effect");
  const graph = raw.effect.graph;
  const chains = hashChains(graph);
  expect(chains.length, "one hash chain seeds the spiral rotation").toBe(1);
  const [chain] = chains;
  expect(
    chain.folded,
    "scalable-obscurance folds mod π, like r187 rand()",
  ).toBe(true);
  // r187 `SAOShader.js` line 143 seeds with `rand(vUv + randomSeed)`. Dropping
  // the `+ seed` term keeps every hash value the PR pins identical (the probe
  // enters at the dot), so pin the operand-shifted equivalence directly. The
  // shift is exact in binary: 0.25 + 0.125 is 0.375, so an operand that really
  // adds `seed` must agree with the unshifted evaluation to the bit.
  expect(
    evaluate(graph, chain.fract, { "attr:uv": [0.125, 0.375], seed: 0.25 }),
  ).toBe(evaluate(graph, chain.fract, { "attr:uv": [0.375, 0.625], seed: 0 }));
  expect(
    PROBES.map((uv) =>
      evaluate(graph, chain.fract, { "attr:uv": uv, seed: 0.25 }),
    ),
  ).toEqual([0.507003361126408, 0.9683571273453708]);
});

it("film grain hashes fract(uv + time) in the mod(π) variant", () => {
  const pass = new FilmPass();
  const effect = pass.effect();
  if (effect.kind !== "graph") throw new Error("expected a graph effect");
  const graph = effect.graph;
  const chains = hashChains(graph);
  expect(chains.length, "one hash chain drives the grain").toBe(1);
  const [chain] = chains;
  expect(chain.folded, "film grain folds mod π, like r187 rand()").toBe(true);
  // r187 `FilmShader.js` line 55 is `rand(fract(vUv + time))` — the `fract`
  // matters because the hash is chaotic in its argument. Pinning the whole
  // chain from the leaves makes dropping either term a value change.
  expect(
    PROBES.map((uv) =>
      evaluate(graph, chain.fract, { "attr:uv": uv, time: 0.37 }),
    ),
  ).toEqual([0.7150411385591724, 0.5905087093597103]);
  // Advancing time must move the value; a chain that ignored `time` would not.
  expect(
    evaluate(graph, chain.fract, { "attr:uv": [0.31, 0.67], time: 0.5 }),
  ).not.toBe(0.7150411385591724);
});

it("rgb-halftone gives each of its five hash chains a distinct operand", () => {
  const graph = halftoneGraph();
  const chains = hashChains(graph);
  expect(chains.length, "five hash chains scatter the screen").toBe(5);
  for (const chain of chains)
    expect(
      chain.folded,
      "rgb-halftone uses the plain HalftoneShader rand",
    ).toBe(false);
  // The PR's pin feeds ONE probe pair and ONE expected pair into all five
  // chains, so it cannot tell them apart. Require the five whole-chain values
  // at a single probe to be pairwise distinct: the shared centre and the four
  // coverage corners must hash different points.
  const values = chains.map((chain) =>
    evaluate(graph, chain.fract, {
      "attr:uv": [0.31, 0.67],
      size: HALFTONE_SIZE,
      screen: HALFTONE_SCREEN,
    }),
  );
  expect(new Set(values).size, "five distinct corner hashes").toBe(5);
  expect(values).toEqual([
    0.6118853411608143, 0.07691619217803236, 0.02268619900860358,
    0.15262703208281891, 0.2567713968210228,
  ]);
  // Each chain must floor its point, as r187's `rand(vec2(floor(point.x),
  // floor(point.y)))` does: an unfloored operand changes the value.
  const operandNodes = chains.map((chain) => graph.nodes[chain.operand]);
  for (const node of operandNodes)
    expect(node.kind, "each hash point is floored").toBe("unary");
  expect(
    operandNodes.every((node) => node.kind === "unary" && node.op === "floor"),
  ).toBe(true);
});

it("glitch noise hashes floor(uv * size * 2) * seed * (1, 50) in the plain variant", () => {
  const pass = new GlitchPass(2, () => 0.5);
  const effect = pass.effect(4, 4, {
    amount: 0.3,
    angle: 0,
    seed: 0.37,
    seedX: 0.2,
    seedY: -0.4,
    distortionX: 0.5,
    distortionY: 0.6,
    bandWidth: 0.05,
  });
  const graph = effect.graph;
  const chains = hashChains(graph);
  expect(chains.length, "one hash chain drives the block noise").toBe(1);
  const [chain] = chains;
  expect(chain.folded, "glitch uses the plain rand without a mod(π) fold").toBe(
    false,
  );
  // r187 `DigitalGlitch.js` line 94 hashes `vec2(xs * seed, ys * seed * 50.)`
  // with `xs = floor(gl_FragCoord.x / 0.5)`. Both factors are load-bearing: the
  // hash is chaotic, so a dropped `* 50` or an unfloored coordinate is a
  // different noise field against exactly the same pixels.
  expect(
    PROBES.map((uv) =>
      evaluate(graph, chain.fract, { "attr:uv": uv, size: [4, 4], seed: 0.37 }),
    ),
  ).toEqual([0.3106106320992694, 0.9533865872799652]);
  // The `* (1, 50)` anisotropy is visible: a square grid must not hash as one.
  const anisotropic = evaluate(graph, chain.fract, {
    "attr:uv": [0.5, 0.5],
    size: [4, 4],
    seed: 0.37,
  });
  const asIfIsotropic = evaluate(graph, chain.fract, {
    "attr:uv": [0.5 / 50, 0.5],
    size: [4, 4],
    seed: 0.37,
  });
  expect(anisotropic).not.toBe(asIfIsotropic);
  pass.dispose();
});

it("every call site's variant matches the rand() its r187 module actually uses", async () => {
  // The variant is a contract with the r187 source, not a tuning knob: the two
  // forms disagree wherever the folded argument crosses an odd multiple of π.
  // `common.glsl.js` `rand()` folds `mod(dt, PI)`; `HalftoneShader.js` and
  // `DigitalGlitch.js` each declare their own `float rand(vec2)` with no fold.
  // Read the pinned package so a `three` bump or a swapped variant fails here.
  const { readFileSync } = await import("node:fs");
  const { createRequire } = await import("node:module");
  const { dirname, join } = await import("node:path");
  const require = createRequire(import.meta.url);
  // `three/addons` resolves to `examples/jsm/Addons.js`: `dirname` is
  // `examples/jsm`, so the shaders sit directly in `shaders` and the common
  // chunk is three levels up, under `src/renderers/shaders/ShaderChunk`.
  const addons = dirname(require.resolve("three/addons"));
  const packageRoot = dirname(dirname(addons));
  const shaders = join(addons, "shaders");

  const source = readFileSync(join(shaders, "HalftoneShader.js"), "utf8");
  const glitch = readFileSync(join(shaders, "DigitalGlitch.js"), "utf8");
  const common = readFileSync(
    join(packageRoot, "src/renderers/shaders/ShaderChunk/common.glsl.js"),
    "utf8",
  );

  /** The body of a `float rand(vec2 …)` declaration in a shader source. */
  const randBody = (text: string): string | undefined =>
    /float\s+rand\s*\(\s*vec2[^)]*\)\s*\{([^}]*)\}/.exec(text)?.[1];

  const commonRand =
    /highp\s+float\s+rand\s*\(\s*const\s+in\s+vec2\s+uv\s*\)\s*\{([^}]*)\}/.exec(
      common,
    )?.[1];
  expect(commonRand, "common.glsl.js declares rand()").toBeDefined();
  expect(commonRand, "common.glsl.js rand() folds mod(·, PI)").toMatch(
    /mod\s*\(/,
  );

  for (const [name, text] of [
    ["HalftoneShader", source],
    ["DigitalGlitch", glitch],
  ] as const) {
    const body = randBody(text);
    expect(body, `${name} declares its own rand()`).toBeDefined();
    expect(
      body,
      `${name}'s rand() hashes the raw dot product without a mod(π) fold`,
    ).not.toMatch(/mod\s*\(/);
  }

  // And the two forms really do disagree at a probe the pins use, so the
  // variant assignment is observable rather than cosmetic.
  const A = 12.9898,
    B = 78.233,
    C = 43758.5453;
  const fract = (x: number) => x - Math.floor(x);
  const dot = 17 * A + 34 * B;
  const folded = fract(Math.sin(dot - Math.PI * Math.floor(dot / Math.PI)) * C);
  const plain = fract(Math.sin(dot) * C);
  expect(folded).toBe(0.1548176907144807);
  expect(plain).toBe(0.15481770489077462);
  expect(folded).not.toBe(plain);
});
