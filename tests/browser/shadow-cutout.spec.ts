import { expect, test } from "@playwright/test";
import { loadProbe } from "./fixtures/cube-background-check.js";

interface ShadowCutoutRow {
  label: string;
  alpha: number;
  alphaToCoverage: boolean;
  actual: number[];
  reference: number[];
  expected: number[];
}

/**
 * Compares the r187 transparent shadow mask with the native WebGL2 caster
 * pass. r187's `WebGLShadowMap` copies `material.alphaTest` onto the depth
 * material — or a fixed 0.5 when `material.alphaToCoverage` is set — and the
 * depth fragment discards below the test, so a fragment under it writes no
 * depth and the receiver texel under it stays lit. The fourJS caster pass
 * must treat an `alphaToCoverage` caster the same way.
 */
export function registerShadowCutoutTest(): void {
  test("transparent shadow cutouts match r187", async ({ page }) => {
    await loadProbe(
      page,
      "shadow-cutout-page.mjs",
      "[data-shadow-cutout=ready]",
    );
    const rows = await page.evaluate(() =>
      (
        window as unknown as {
          shadowCutoutProbe(): Promise<ShadowCutoutRow[]>;
        }
      ).shadowCutoutProbe(),
    );
    expect(rows).toHaveLength(4);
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
    const below = byLabel.get("cutout-below");
    const above = byLabel.get("cutout-above");
    const opaque = byLabel.get("opaque-control");
    const noTest = byLabel.get("no-test");
    expect(below).toBeDefined();
    expect(above).toBeDefined();
    expect(opaque).toBeDefined();
    expect(noTest).toBeDefined();
    // Every row's lit column stays exactly the clear color on both engines —
    // a mask that darkens the wrong texel fails here — and the shadowed rows
    // darken by exactly the receiver's own opacity, not halfway.
    for (const row of [below, above, opaque, noTest]) {
      expect(row!.actual[4], `${row!.label} outside stays lit`).toBe(
        row!.expected[4],
      );
      expect(row!.reference[4], `${row!.label} r187 outside stays lit`).toBe(
        row!.expected[4],
      );
    }
    expect(below!.actual[0]).toBe(below!.expected[0]);
    expect(above!.actual[0]).toBeLessThan(below!.actual[0]);
    expect(opaque!.actual[0]).toBeLessThan(below!.actual[0]);
    expect(noTest!.actual[0]).toBeLessThan(below!.actual[0]);
    for (const row of [above, opaque, noTest])
      expect(row!.actual[0]).toBe(row!.expected[0]);
  });
}

registerShadowCutoutTest();
