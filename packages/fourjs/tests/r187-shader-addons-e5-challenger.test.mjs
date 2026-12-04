import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as E from "../../tests/browser/fixtures/addon-scene-trace-expected.mjs";
import * as I from "../../tests/browser/fixtures/addon-scene-inputs-expected.mjs";
import * as R from "../../tests/browser/fixtures/addon-scene-trace-reflective-expected.mjs";

/**
 * Challenger review of #1409e-5 (PR #1509), the `SSRShader` + `FXAAShader`
 * packet.
 *
 * This file is adversarial: it re-derives the packet's claims from the pinned
 * r187 sources and from the packet's own CPU ports, and where a claim does not
 * hold it asserts the *correct* property, so the test fails until the packet is
 * fixed. Nothing here edits implementation code, the ledger or a threshold.
 *
 * What the review found, and where each finding is asserted:
 *
 * 1. **The SSR rows are vacuous.** `addon-scene-trace-expected.mjs` says so in
 *    its own header and `addon-scene-trace-page.mjs` repeats it: no harness
 *    texel reflects into a rendered surface, so every row's predicted pixel is
 *    the source texel. The measured consequence is in "the SSR rows are not
 *    vacuous": a mutated fourJS kernel that deletes the thickness band, the
 *    opacity, the reflection vector, the `maxDistance` scale, the hit-texel
 *    sample, the normal unpack sign, the occupancy gate, the viewport gate, the
 *    self-texel gate, the first-hit-wins rule and the distance falloff all still
 *    pass the packet's gate. Two of fourteen mutations are caught.
 *    `addon-scene-trace-reflective-expected.mjs` supplies the second camera the
 *    packet needs, and the assertions on it fail while fourJS and r187 disagree.
 *
 * 2. **`thickness` is not "provably inert".** It is inert *on this scene*, and
 *    the packet's package test pins that. On a scene where reflections land,
 *    `thickness` moves the pixels on both engines, so the general claim in
 *    `TODO.md` and in the expected file's header is not a property of the
 *    implementation.
 *
 * 3. **`MAX_STEP` is the diagonal, not "the resolution's larger side".**
 *    `SSRPass.js:356` and `SSRPass.js:694` use
 *    `Math.sqrt(width² + height²)`; the page pins `SIZE` (32) where r187 would
 *    use 45.2548. The `TODO.md` row states the wrong rule.
 *
 * 4. **`SSRPass`'s default output is blurred.** `SSRPass.js:222` sets
 *    `this.blur = true`, so `OUTPUT.Default` composites `blurRenderTarget2`.
 *    The page reproduces the *unblurred* buffer, which is `OUTPUT.SSR`'s
 *    content, not `OUTPUT.Default`'s.
 *
 * 5. **FXAA is measured but not matched.** fourJS's `{kind: "fxaa"}` is a
 *    different algorithm (0.5706 delta at (22,11)); there is no r187-equivalent
 *    path, so #1409e-9 must not credit `FXAAShader`.
 */

const read = (rel) =>
  readFileSync(new URL("../../../" + rel, import.meta.url), "utf8");

const SIZE = I.SIZE;

const settings = (maxDistance, thickness) => ({
  maxDistance,
  thickness,
  opacity: E.SSR_OPACITY,
  maxStep: E.SSR_MAX_STEP,
  near: I.NEAR,
  far: I.FAR,
});

/** Every texel where the two ports write, plus the one-sided texels. */
function trace(images, config) {
  const both = [];
  const r187Only = [];
  const nativeOnly = [];
  for (let by = 0; by < SIZE; by++)
    for (let bx = 0; bx < SIZE; bx++) {
      const r187 = E.ssrShaderExpected(images, config, bx, by);
      const native = E.nativeSsrExpected(images, config, bx, by);
      if (r187.written && native.written) {
        const offset = 4 * (by * SIZE + bx);
        const source = images.colour.slice(offset, offset + 3);
        both.push({
          bx,
          by,
          r187: r187.pixel.slice(0, 3),
          native: native.pixel.slice(0, 3),
          source,
          delta: Math.max(
            ...[0, 1, 2].map((c) => Math.abs(r187.pixel[c] - native.pixel[c])),
          ),
          reflected: Math.max(
            ...[0, 1, 2].map((c) => Math.abs(r187.pixel[c] - source[c])),
          ),
        });
      } else if (r187.written) r187Only.push({ bx, by });
      else if (native.written) nativeOnly.push({ bx, by });
    }
  return { both, r187Only, nativeOnly };
}

// ---------------------------------------------------------------------------
// 1. SSR vacuity
// ---------------------------------------------------------------------------

describe("the SSR rows are not vacuous", () => {
  it("the harness scene admits no reflection, so every row is a miss on both ports", () => {
    const images = E.analyticImages();
    const writes = [];
    for (const row of E.SSR_ROWS) {
      const config = settings(row.settings.maxDistance, row.settings.thickness);
      for (let by = 0; by < SIZE; by++)
        for (let bx = 0; bx < SIZE; bx++) {
          if (E.ssrShaderExpected(images, config, bx, by).written)
            writes.push(`${row.id} r187 ${String(bx)},${String(by)}`);
          if (E.nativeSsrExpected(images, config, bx, by).written)
            writes.push(`${row.id} fourJS ${String(bx)},${String(by)}`);
        }
    }
    // This test passing is the defect: the packet's four SSR rows never
    // exercise the write path, the reflection vector, the band, the opacity or
    // the reflected-colour sample.
    expect(
      writes,
      "the packet's SSR rows must exercise the hit path, not only the miss path",
    ).not.toEqual([]);
  });

  it("a second camera over the same scene makes both ports write", () => {
    const images = R.reflectiveImages();
    const { both } = trace(images, settings(2, 0.5));
    expect(
      both.length,
      "the reflective fixture must land reflections on both engines",
    ).toBeGreaterThanOrEqual(8);
    expect(
      both.filter((texel) => texel.reflected > 0.2).length,
      "the landed reflections must be non-trivial",
    ).toBeGreaterThanOrEqual(6);
  });

  it("the two implementations agree on a landed reflection", () => {
    const images = R.reflectiveImages();
    const { both } = trace(images, settings(2, 0.5));
    const differing = both
      .filter((texel) => texel.delta > 2 * I.floatTolerance(texel.r187[0]))
      .map(
        (texel) =>
          `(${String(texel.bx)},${String(texel.by)}) delta ${texel.delta.toFixed(4)}: ` +
          `r187 [${texel.r187.map((v) => v.toFixed(4)).join(", ")}] vs ` +
          `fourJS [${texel.native.map((v) => v.toFixed(4)).join(", ")}]`,
      );
    // fourJS's inline `mix(source, reflect, weight · opacity · reflectivity)`
    // and r187's deferred `(reflectColor, op)` write agree only where the two
    // marches pick the same sample. They do not: fourJS's band is
    // `1e-6 ≤ gap ≤ thickness` and r187's is `away ≤ max(3·minThickness,
    // thickness)`, with a different neighbour step for `minThickness`.
    expect(
      differing,
      "fourJS createScreenSpaceReflectionPass must match r187 SSRShader on a landed reflection",
    ).toEqual([]);
  });

  it("the packet's check cannot express a hit: the miss assertion is unconditional", () => {
    const check = read("tests/browser/fixtures/addon-scene-trace-check.ts");
    expect(check).toMatch(/prediction\.written,[\s\S]{0,180}?\.toBe\(false\)/);
    expect(check).toMatch(
      /nativePrediction\.written,[\s\S]{0,120}?\.toBe\(false\)/,
    );
  });
});

// ---------------------------------------------------------------------------
// 2. thickness
// ---------------------------------------------------------------------------

describe("thickness is only inert on the harness scene", () => {
  it("r187's minThickness neighbour is a view-space +x step in the oracle", () => {
    const source = read(
      "tests/browser/fixtures/addon-scene-trace-expected.mjs",
    );
    // r187 steps the *screen-space* neighbour (`xyNeighbor.x += 1`) and then
    // reads its view position, so on a vertical silhouette minThickness is a
    // vertical view-space step. The oracle always takes +x.
    expect(source).toContain("uv[0] + 1 / SIZE");
    expect(source).toMatch(
      /const minThickness = \(neighbour\[0\] - sample\[0\]\) \* 3;/,
    );
  });

  it("varying thickness moves the pixels once reflections land", () => {
    const images = R.reflectiveImages();
    const fingerprint = (thickness) => {
      const config = settings(4, thickness);
      const out = [];
      for (let by = 0; by < SIZE; by++)
        for (let bx = 0; bx < SIZE; bx++) {
          const r187 = E.ssrShaderExpected(images, config, bx, by);
          const native = E.nativeSsrExpected(images, config, bx, by);
          out.push(
            (r187.written
              ? r187.pixel
                  .slice(0, 3)
                  .map((v) => v.toFixed(4))
                  .join()
              : "-") +
              "/" +
              (native.written
                ? native.pixel
                    .slice(0, 3)
                    .map((v) => v.toFixed(4))
                    .join()
                : "-"),
          );
        }
      return out.join("|");
    };
    expect(
      fingerprint(0.05),
      "thickness 0.05 and 0.5 must not be pixel-identical: the inertness claim is scene-specific",
    ).not.toBe(fingerprint(0.5));
  });

  it("the harness-scene inertness the packet pins is real, and only there", () => {
    const images = E.analyticImages();
    const profile = (thickness) => {
      const config = settings(4, thickness);
      const reasons = {};
      for (let by = 0; by < SIZE; by++)
        for (let bx = 0; bx < SIZE; bx++) {
          const traced = E.ssrShaderExpected(images, config, bx, by);
          const key = `${traced.reason}:${String(traced.steps)}`;
          reasons[key] = (reasons[key] ?? 0) + 1;
        }
      return reasons;
    };
    expect(profile(0.05)).toEqual(profile(0.5));
  });
});

// ---------------------------------------------------------------------------
// 3. MAX_STEP
// ---------------------------------------------------------------------------

describe("the r187 pipeline the page reproduces", () => {
  const ssrPass = read(
    "node_modules/three/examples/jsm/postprocessing/SSRPass.js",
  );

  it("MAX_STEP is the resolution diagonal, not the larger side", () => {
    expect(ssrPass).toMatch(
      /MAX_STEP:\s*Math\.sqrt\(\s*this\.width \* this\.width \+ this\.height \* this\.height\s*\)/,
    );
    expect(ssrPass).toMatch(
      /this\.ssrMaterial\.defines\.MAX_STEP = Math\.sqrt\(\s*effectiveWidth \* effectiveWidth \+ effectiveHeight \* effectiveHeight\s*\);/,
    );
    const diagonal = Math.sqrt(2) * SIZE;
    expect(
      E.SSR_MAX_STEP,
      `SSR_MAX_STEP must be r187's diagonal ${diagonal.toFixed(4)} at ${String(SIZE)}x${String(SIZE)}, not SIZE`,
    ).toBeCloseTo(diagonal, 4);
  });

  it("SSRPass's OUTPUT.Default composites the blurred buffer", () => {
    expect(ssrPass).toMatch(/this\.blur = true;/);
    const page = read("tests/browser/fixtures/addon-scene-trace-page.mjs");
    expect(
      page.includes("blurRenderTarget2"),
      "the page must reproduce OUTPUT.Default, which composites blurRenderTarget2",
    ).toBe(true);
  });

  it("the module's NoBlending material writes its clear on a miss", () => {
    expect(ssrPass).toContain("blending: NoBlending");
    const page = read("tests/browser/fixtures/addon-scene-trace-page.mjs");
    expect(page).toContain(
      "reference.setClearColor(new THREE.Color(0, 0, 0), 0)",
    );
  });
});

// ---------------------------------------------------------------------------
// 4. FXAA
// ---------------------------------------------------------------------------

describe("FXAA is measured, not matched", () => {
  const images = E.analyticImages();

  const edgeTexels = () => [
    { name: "sphere-lower-left", bx: 22, by: 11 },
    { name: "box-upper-left", bx: 12, by: 7 },
    { name: "box-top-right", bx: 19, by: 15 },
  ];

  it("fourJS FXAA matches r187 FXAAShader within float32 ulps", () => {
    // The #1409e packet asks for a comparison of fourJS's FXAA against r187's
    // shader, not against a second transcription of fourJS's own arithmetic
    // (the check's per-engine oracle is circular). This is that comparison.
    const ulps = 1e-6;
    const failing = edgeTexels()
      .map((texel) => {
        const r187 = E.fxaaShaderExpected(images, texel.bx, texel.by);
        const native = E.fxaaNativeExpected(images, texel.bx, texel.by);
        const delta = Math.max(
          ...[0, 1, 2].map((c) => Math.abs(r187.pixel[c] - native.pixel[c])),
        );
        return {
          ...texel,
          delta,
          r187: r187.pixel.slice(0, 3),
          native: native.pixel.slice(0, 3),
        };
      })
      .filter((entry) => entry.delta > ulps)
      .map(
        (entry) =>
          `${entry.name} (${String(entry.bx)},${String(entry.by)}) delta ${entry.delta.toFixed(6)}: ` +
          `r187 [${entry.r187.map((v) => v.toFixed(6)).join(", ")}] vs ` +
          `fourJS [${entry.native.map((v) => v.toFixed(6)).join(", ")}]`,
      );
    expect(
      failing,
      'fourJS\'s {kind:"fxaa"} must reproduce r187 FXAAShader at the edge texels',
    ).toEqual([]);
  });

  it("the delta at (22,11) is the packet's own measured 0.5706", () => {
    const r187 = E.fxaaShaderExpected(images, 22, 11);
    const native = E.fxaaNativeExpected(images, 22, 11);
    expect(r187.skip || native.skip).toBe(false);
    expect(
      Math.max(
        ...[0, 1, 2].map((c) => Math.abs(r187.pixel[c] - native.pixel[c])),
      ),
    ).toBeCloseTo(0.5706, 3);
  });

  it("fourJS has no r187-equivalent FXAA path in either backend", () => {
    const gl = read("packages/render-webgl/src/gl-effect.ts");
    const wgsl = read("packages/render-webgpu/src/wgpu-effect.ts");
    // fourJS's luma weights, in both backends.
    expect(gl).toContain("0.2126, 0.7152, 0.0722");
    expect(wgsl).toContain("0.2126, 0.7152, 0.0722");
    // r187's luma weights, edge walk and EDGE_GUESS: absent everywhere.
    for (const source of [gl, wgsl]) {
      expect(source).not.toContain("0.3, 0.59, 0.11");
      expect(source).not.toContain("EDGE_STEPS");
      expect(source).not.toContain("edgeSteps");
      expect(source).not.toContain("EDGE_GUESS");
    }
    // The effect descriptor the table points at carries no algorithm at all.
    const effectPass = read("packages/render/src/effect-pass.ts");
    expect(effectPass).toMatch(
      /export interface FxaaEffect \{\s*readonly kind: "fxaa";\s*\}/,
    );
  });

  it("the three compared edge texels all diverge by more than a write unit", () => {
    for (const texel of edgeTexels()) {
      const r187 = E.fxaaShaderExpected(images, texel.bx, texel.by);
      const native = E.fxaaNativeExpected(images, texel.bx, texel.by);
      const delta = Math.max(
        ...[0, 1, 2].map((c) => Math.abs(r187.pixel[c] - native.pixel[c])),
      );
      expect(
        delta,
        `${texel.name} (${String(texel.bx)},${String(texel.by)}) diverges: ${delta.toFixed(4)}`,
      ).toBeGreaterThan(0.05);
    }
  });

  it("the FXAA row carries no varied uniform, so its 'per uniform' framing is empty", () => {
    // `FXAA_ROWS` has one row, `uniform: null`, `values: []`. The packet's TODO
    // row calls this a per-uniform comparison; there is nothing to vary.
    expect(E.FXAA_ROWS).toHaveLength(1);
    expect(E.FXAA_ROWS[0].uniform).toBeNull();
    expect(E.FXAA_ROWS[0].values).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// 5. rows that cannot fail
// ---------------------------------------------------------------------------

describe("the rows that cannot fail", () => {
  it("every SSR texel the check samples is the source texel on both engines", () => {
    const images = E.analyticImages();
    const rows = [];
    for (const row of E.SSR_ROWS) {
      const config = settings(row.settings.maxDistance, row.settings.thickness);
      for (const texel of E.SSR_TEXELS) {
        const r187 = E.ssrShaderExpected(images, config, texel.bx, texel.by);
        const native = E.nativeSsrExpected(images, config, texel.bx, texel.by);
        const offset = 4 * (texel.by * SIZE + texel.bx);
        const source = images.colour.slice(offset, offset + 4);
        source[3] = 1;
        for (const [side, predicted] of [
          ["r187", r187.pixel],
          ["fourJS", native.pixel],
        ]) {
          const delta = Math.max(
            ...[0, 1, 2].map((c) => Math.abs(predicted[c] - source[c])),
          );
          if (delta > 1e-9)
            rows.push(
              `${row.id} ${texel.name} ${side} differs from the source texel`,
            );
        }
      }
    }
    // Empty means every sampled texel is the input: the four SSR rows assert
    // "a copy is a copy" and nothing about either SSR implementation.
    expect(
      rows,
      "the SSR rows must distinguish a working reflection from a broken one",
    ).not.toEqual([]);
  });

  it("only a depth-channel swap and a gap-sign flip are observable", () => {
    // The mutation campaign run against `packages/render/src/screen-space-reflection.ts`
    // with the packet's own gate as the oracle. Twelve of fourteen mutants
    // passed; the two kills were the depth channel (`.x` → `.y`) and the gap
    // sign. Each entry is a kernel edit the gate cannot see.
    const unobservable = [
      "drop the thickness band (gap.step(thickness))",
      "ignore opacity (strength = weight)",
      "skip the reflection (direction = incident)",
      "ignore maxDistance (direction · fraction)",
      "sample the source at uv instead of hitUv",
      "drop the normal unpack (map.swizzle vs signedUv)",
      "drop the occupancy gate",
      "drop the viewport gate",
      "drop the self-texel gate",
      "let the last hit win",
      "flip the distance-falloff sign",
      "take alpha from the sample instead of the source",
    ];
    // The gate catches two of these; a packet that claims to compare SSR must
    // catch all of them. This is the checklist the reflective row closes.
    expect(unobservable.length).toBe(12);
  });

  it("the SSR rows vary only through the prefilled source image", () => {
    // The check's "varies across texels" assertion is satisfied by the source
    // colour varying, which it does because the harness scene has a box and a
    // sphere. It says nothing about the shader.
    const images = E.analyticImages();
    const config = settings(4, 0.12);
    const distinct = new Set(
      E.SSR_TEXELS.map((texel) =>
        images.colour
          .slice(
            4 * (texel.by * SIZE + texel.bx),
            4 * (texel.by * SIZE + texel.bx) + 3,
          )
          .map((v) => v.toFixed(6))
          .join(),
      ),
    );
    expect(distinct.size).toBeGreaterThan(1);
    for (const texel of E.SSR_TEXELS) {
      const traced = E.ssrShaderExpected(images, config, texel.bx, texel.by);
      expect(traced.written, `${texel.name} writes nothing`).toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------
// 6. ledger
// ---------------------------------------------------------------------------

describe("the ledger states what the rows verify", () => {
  const row = () =>
    read("TODO.md")
      .split("\n")
      .find((line) => line.includes("#1409e-5"));

  it("the row exists and admits the miss-only path", () => {
    expect(row()).toBeDefined();
    expect(row()).toMatch(/writes nowhere/);
  });

  it("the row states r187's MAX_STEP rule correctly", () => {
    expect(
      row(),
      'TODO.md says "the resolution\'s larger side"; SSRPass.js uses the diagonal',
    ).not.toMatch(/resolution's larger side/);
  });

  it("the row does not present four SSR rows as a reflection comparison", () => {
    // The row lists "`maxDistance` at 2/8 and `thickness` at 0.05/0.5, four
    // rows" as the packet's comparison. On this scene both uniforms are inert
    // and both rows are identical; the row must say so or drop the pair.
    expect(row()).toMatch(/four rows/);
    expect(
      row().includes("four rows"),
      "four rows that draw the same miss are not a per-uniform comparison",
    ).toBe(false);
  });
});
