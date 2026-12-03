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
}
