import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

/**
 * The rows the fixture renders, restated here rather than imported: the
 * fixture and its oracle are `.mjs` modules that `tests`' `tsconfig` does not
 * typecheck, and a spec that imported them could not compile. Restating the
 * ordered list is also what makes a fixture that silently drops a row fail —
 * the builder's four-row version would have gone on passing with `cutoff-*`
 * rows absent.
 */
const SHADOW_CUTOUT_LABELS = [
  "cutout-below",
  "cutout-above",
  "opaque-control",
  "no-test",
  "cutoff-below",
  "cutoff-above",
  "cutoff-equal",
  "atoc-overrides-cutoff",
  "opacity-half",
  "base-alpha",
  "atoc-no-map",
  "atoc-no-map-opaque",
] as const;

interface ShadowCutoutRow {
  label: string;
  alpha: number | null;
  alphaToCoverage: boolean;
  cutoff?: number | null;
  opacity?: number;
  baseAlpha?: number;
  actual: number[];
  reference: number[];
  expected: number[];
}

/** The spatial rows, restated for the same reason as {@link SHADOW_CUTOUT_LABELS}. */
const SHADOW_CUTOUT_SPATIAL_LABELS = [
  "spatial-columns",
  "spatial-offset-u",
  "spatial-repeat-u",
  "spatial-rows",
  "spatial-offset-v",
] as const;

interface SpatialRow {
  label: string;
  map: number[][];
  alphaToCoverage: boolean;
  cutoff?: number | null;
  transform?: {
    offset?: [number, number];
    repeat?: [number, number];
    rotation?: number;
  };
  actual: number[];
  reference: number[];
}

/**
 * Compares the r187 transparent shadow mask with the native caster pass on
 * whichever Playwright project loads the probe — `chromium` runs fourJS's
 * WebGL2 caster pass, `webgpu` runs the WebGPU one, and both compare against
 * the same r187 `WebGLRenderer` because the rule under test is
 * `WebGLShadowMap.getDepthMaterial`'s: `material.alphaTest` copied onto the
 * depth material — or a fixed 0.5 when `material.alphaToCoverage` is set —
 * and the depth fragment discards where the map's alpha sits below the test
 * (the depth material's own opacity stays 1). The fourJS caster pass must
 * treat an `alphaToCoverage` caster the same way on both backends.
 */
export function registerShadowCutoutTest(): void {
  for (const family of [
    "lit",
    "unlit",
    "sprite",
    "skinned-lit",
    "skinned-unlit",
  ]) {
    test(
      family + " shadow map coverage matches an r187 mapped quad",
      async ({ page }, info) => {
        await loadProbe(
          page,
          "shadow-cutout-page.mjs",
          "[data-shadow-cutout=ready]",
        );
        const rows = await page.evaluate(
          ({ gpu, family }) =>
            (
              window as unknown as {
                shadowCutoutSpatialProbe(
                  g: boolean,
                  f: string,
                ): Promise<SpatialRow[]>;
              }
            ).shadowCutoutSpatialProbe(gpu, family),
          { gpu: info.project.name === "webgpu", family },
        );
        const patterns: Record<string, number[]> = {
          masked: [64, 32],
          "fixed-half": [64, 32],
          "all-discard": [64, 64],
          "opaque-control": [32, 32],
          "opt-out": [64, 64],
        };
        expect(rows.map((row) => row.label)).toEqual(Object.keys(patterns));
        for (const { label, actual, reference } of rows) {
          for (const [i, x] of [1, 5, 12].entries()) {
            const offset = 4 * (16 * 8 + x);
            const red = i === 2 ? 64 : patterns[label][i];
            expect(reference[offset], label + " r187").toBe(red);
            expect(actual[offset], label + " native").toBe(red);
            for (let c = 0; c < 4; c++)
              expect(
                Math.abs(actual[offset + c] - reference[offset + c]),
                label,
              ).toBeLessThanOrEqual(2);
          }
        }
      },
    );
  }

  test("transparent shadow cutouts match r187", async ({ page }, testInfo) => {
    await loadProbe(
      page,
      "shadow-cutout-page.mjs",
      "[data-shadow-cutout=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            shadowCutoutProbe(g: boolean): Promise<ShadowCutoutRow[]>;
          }
        ).shadowCutoutProbe(gpu),
      testInfo.project.name === "webgpu",
    );
    expect(rows.map((row) => row.label)).toEqual([...SHADOW_CUTOUT_LABELS]);
    for (const row of rows) {
      for (const side of [row.actual, row.reference]) {
        for (let i = 0; i < 8; i++)
          expect(
            Math.abs(side[i] - row.expected[i]),
            JSON.stringify(row),
          ).toBeLessThanOrEqual(2);
      }
      for (let i = 0; i < 8; i++)
        expect(
          Math.abs(row.actual[i] - row.reference[i]),
          JSON.stringify(row),
        ).toBeLessThanOrEqual(2);
    }
    const byLabel = new Map(rows.map((row) => [row.label, row]));
    const row = (label: string) => {
      const found = byLabel.get(label);
      if (!found) throw new Error(`missing row ${label}`);
      return found;
    };
    // Every row's lit column stays exactly the clear color on both engines —
    // a mask that darkens the wrong texel fails here.
    for (const label of SHADOW_CUTOUT_LABELS) {
      const found = row(label);
      expect(found.actual[4], `${found.label} outside stays lit`).toBe(
        found.expected[4],
      );
      expect(found.reference[4], `${found.label} r187 outside stays lit`).toBe(
        found.expected[4],
      );
    }
    // A row whose expected value is the lit clear colour must read back as the
    // clear colour, and a shadowed row must be darker. Without this pair the
    // per-row `expected` comparison could pass on a fixture that never
    // darkens anything.
    for (const label of SHADOW_CUTOUT_LABELS) {
      const found = row(label);
      const shadows = found.expected[0] !== Math.round(0.25 * 255);
      if (shadows) {
        expect(found.actual[0], `${found.label} darkens`).toBeLessThan(
          Math.round(0.25 * 255),
        );
        expect(found.actual[0], `${found.label} matches expected`).toBe(
          found.expected[0],
        );
      } else {
        expect(found.actual[0], `${found.label} stays lit`).toBe(
          found.expected[0],
        );
      }
    }
    // The packet's headline pair: a hole and an opaque control at the same
    // receiver texel must differ.
    expect(row("cutout-below").actual[0]).toBeGreaterThan(
      row("opaque-control").actual[0],
    );
    // The two halves of r187's rule must both be exercised, and the
    // `alphaCutoff` half must actually cut: a plain `alphaTest` above the
    // map's alpha is lit, one below is shadowed.
    expect(row("cutoff-below").actual[0]).toBeGreaterThan(
      row("cutoff-above").actual[0],
    );
    // `alphaToCoverage` overrides an explicit cutoff rather than blending.
    expect(row("atoc-overrides-cutoff").actual[0]).toBe(
      row("cutout-above").actual[0],
    );
    // r187's depth material never reads the caster's own surface alpha, so a
    // semi-transparent caster with a surviving map still writes its shadow.
    for (const label of ["opacity-half", "base-alpha"]) {
      expect(
        row(label).actual[0],
        `${label} shadows like an opaque caster`,
      ).toBe(row("opaque-control").actual[0]);
    }
  });

  /**
   * The spatial half of the same rule.
   *
   * Every row above drives its coverage through a 1×1 map, so the whole caster
   * is one uniform either/or: a pass that samples the map at the wrong UV, or
   * that never uploads the material's UV transform at all, still produces the
   * same flat silhouette and passes. These rows give the map a shape and read
   * four receiver columns across the caster's footprint, so the *position* of
   * the hole is what is asserted — against a mask restated here, not against
   * the probe's own numbers.
   *
   * `1` means the receiver texel is shadowed, `0` that it stays lit. Columns
   * are the caster's footprint, receiver x = 0..7 of a 16-wide target whose
   * half-width caster sits at `x = -0.5`, so caster UV `u = (x + 0.5) / 8`.
   */
  test("spatially varying shadow cutouts land where r187 puts them", async ({
    page,
  }, testInfo) => {
    await loadProbe(
      page,
      "shadow-cutout-page.mjs",
      "[data-shadow-cutout=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            shadowCutoutSpatialProbe(g: boolean): Promise<SpatialRow[]>;
          }
        ).shadowCutoutSpatialProbe(gpu),
      testInfo.project.name === "webgpu",
    );
    expect(rows.map((row) => row.label)).toEqual([
      ...SHADOW_CUTOUT_SPATIAL_LABELS,
    ]);
    // Two columns inside the caster's footprint, one well outside it.
    const SAMPLE_XS = [1, 5];
    const OUTSIDE_X = 12;
    const SAMPLE_ROW = 8;
    const SIZE = 16;
    const LIT = [64, 128, 255, 255];
    const SHADOWED = [32, 64, 128, 255];
    const texel = (bytes: number[], x: number, y = SAMPLE_ROW) => [
      bytes[4 * (y * SIZE + x)],
      bytes[4 * (y * SIZE + x) + 1],
      bytes[4 * (y * SIZE + x) + 2],
      bytes[4 * (y * SIZE + x) + 3],
    ];
    const expected: Record<string, number[]> = {
      // A two-texel map with the dark texel on the right: columns 1 and 5 are
      // a quarter and three quarters of the way across the caster, each a
      // whole texel from the seam at `u = 0.5`, so the right one shadows.
      "spatial-columns": [0, 1],
      // Half a period of `offset` swaps the two halves.
      "spatial-offset-u": [1, 0],
      // `repeat: [0.5, 1]` puts only the map's dark first texel inside the
      // footprint, so both asserted columns shadow — where the row above
      // leaves its right half lit.
      "spatial-repeat-u": [1, 1],
    };
    for (const row of rows) {
      const pattern = expected[row.label];
      for (const [index, x] of SAMPLE_XS.entries()) {
        // The V-varying rows are checked below, row by row.
        if (!pattern) continue;
        const want = pattern[index] === 1 ? SHADOWED : LIT;
        // r187 first: the row's claim about the map and the transform has to be
        // true of the reference, or the row is testing nothing.
        expect(
          texel(row.reference, x)[0],
          `${row.label} r187 column ${String(x)}`,
        ).toBe(want[0]);
        // ...and then the native pass under test.
        expect(
          texel(row.actual, x)[0],
          `${row.label} native column ${String(x)}`,
        ).toBe(want[0]);
      }
      // The column outside the caster's footprint stays the clear colour, so a
      // pass that spreads a mask across the whole receiver cannot pass.
      expect(texel(row.actual, OUTSIDE_X)).toEqual(LIT);
      expect(texel(row.reference, OUTSIDE_X)).toEqual(LIT);
    }
    // The V-varying pair: a 2×1 map, dark texel at the bottom, read a quarter
    // of the way in from each edge. The `offset` row is the same map half a
    // period later, so the two rows must disagree at those rows while each
    // still matching r187 everywhere it is sampled.
    const UPPER_ROW = 5;
    const LOWER_ROW = SIZE - 6;
    const vertical = {
      // The map's dark texel lands in the caster's *lower* half here, because
      // one V flip comes from r187 walking `vMapUv` from the bottom of the
      // quad and the other from the fixture reading back top row first. The
      // sampled rows sit a little inside each edge, clear of the half-column
      // bleed the box-filtered shadow map puts at the seam.
      "spatial-rows": { upper: LIT[0], lower: SHADOWED[0] },
      "spatial-offset-v": { upper: SHADOWED[0], lower: LIT[0] },
    } as const;
    for (const [label, want] of Object.entries(vertical)) {
      const found = rows.find((row) => row.label === label);
      if (!found) throw new Error(`missing row ${label}`);
      for (const [y, value] of [
        [UPPER_ROW, want.upper],
        [LOWER_ROW, want.lower],
      ] as const) {
        expect(
          texel(found.reference, 1, y)[0],
          `${label} r187 row ${String(y)}`,
        ).toBe(value);
        expect(
          texel(found.actual, 1, y)[0],
          `${label} native row ${String(y)}`,
        ).toBe(value);
      }
      // Both engines must also agree over the caster's full height, within the
      // half-column the two shadow maps' different footprints bleed at the
      // seam: a caster split the wrong way round differs by a whole half-tone
      // (32 vs 64) over eight rows, not by one seam texel.
      for (let y = 0; y < SIZE; y++)
        for (const x of [1, 5])
          expect(
            Math.abs(
              texel(found.actual, x, y)[0] - texel(found.reference, x, y)[0],
            ),
            `${label} native (${String(x)}, ${String(y)}) vs r187`,
          ).toBeLessThanOrEqual(12);
    }
  });
}
