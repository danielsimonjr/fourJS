import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

/** The r187 `three/tsl` names this fixture compares, one row each. */
export const BSDF_GGX_OPS = [
  "BRDF_GGX",
  "BRDF_Lambert",
  "BRDF_Sheen",
  "D_GGX",
  "D_GGX_Anisotropic",
  "F_Schlick",
  "Schlick_to_F0",
  "V_GGX_SmithCorrelated",
  "V_GGX_SmithCorrelated_Anisotropic",
  "DFGLUT",
  "getGeometryRoughness",
  "getRoughness",
  "BRDF_GGX_anisotropy",
] as const;

interface BsdfRow {
  readonly op: string;
  /** fourJS fragments, RGBA each, in row-major order. */
  readonly pixels: number[][];
  /** The same fragments as r187 draws them. */
  readonly reference: number[][];
  /** The independent CPU value at each fragment. */
  readonly expected: number[][];
}

/** One binary16 unit at `magnitude`, the comparison target's own resolution. */
function halfUnit(magnitude: number): number {
  const scale =
    magnitude > 0 ? 2 ** Math.floor(Math.log2(Math.abs(magnitude))) : 2 ** -14;
  return Math.max(2 ** -24, scale * 2 ** -10);
}

/** How far a row's values spread, over every channel it fills. */
function spread(pixels: readonly (readonly number[])[]): number {
  let low = Infinity,
    high = -Infinity;
  for (const pixel of pixels)
    for (const value of pixel) {
      low = Math.min(low, value);
      high = Math.max(high, value);
    }
  return high - low;
}

/** The largest magnitude a row reaches — i.e. how far it is from the clear. */
function peak(pixels: readonly (readonly number[])[]): number {
  let result = 0;
  for (const pixel of pixels)
    for (const value of pixel) result = Math.max(result, Math.abs(value));
  return result;
}

/**
 * Compares the fourJS BSDF helpers against r187's `three/tsl` exports pixel by
 * pixel on whichever Playwright project loads the probe, and against the CPU
 * oracle in `shader-bsdf-ggx-expected.mjs`.
 *
 * Three things are required of every row, because a comparison can otherwise
 * "pass" while comparing nothing (#1426 sampled an empty framebuffer):
 *
 * 1. it varies across the view — a constant row proves no arithmetic;
 * 2. it reaches away from the transparent-black clear on **each** side, so
 *    neither framebuffer was empty;
 * 3. fourJS and r187 land on exactly the same binary16 texel, and both agree
 *    with the independent CPU computation to within four half-units of that
 *    channel (eight half-units of the row peak on the `dFdx` roughness rows).
 *
 * The CPU oracle is a separate `.mjs` file with no renderer import: replacing it
 * with a readback would make check 3 pass by construction.
 */
export function registerBsdfGgxTest(): void {
  test("BSDF helpers match r187 on both backends", async ({
    page,
  }, testInfo) => {
    await loadProbe(page, "shader-bsdf-ggx-page.mjs", "[data-bsdf-ggx=ready]");
    const probe = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            bsdfGgxProbe(g: boolean): Promise<{
              ops: string[];
              rows: BsdfRow[];
            }>;
          }
        ).bsdfGgxProbe(gpu),
      testInfo.project.name === "webgpu",
    );
    for (const name of BSDF_GGX_OPS) expect(probe.ops, name).toContain(name);
    expect(probe.rows).toHaveLength(probe.ops.length);

    for (const row of probe.rows) {
      const count = 16 * 16;
      expect(row.pixels, row.op).toHaveLength(count);
      expect(row.reference, row.op).toHaveLength(count);
      expect(row.expected, row.op).toHaveLength(count);

      expect(spread(row.pixels), `${row.op} varies on fourJS`).toBeGreaterThan(
        1e-3,
      );
      expect(spread(row.reference), `${row.op} varies on r187`).toBeGreaterThan(
        1e-3,
      );
      expect(peak(row.pixels), `${row.op} drawn on fourJS`).toBeGreaterThan(
        1e-4,
      );
      expect(peak(row.reference), `${row.op} drawn on r187`).toBeGreaterThan(
        1e-4,
      );

      // Screen derivatives (`dFdx`/`dFdy`) are not bit-stable across backends,
      // so geometry-roughness rows keep eight half-units of the row peak. Every
      // other row uses four half-units of that channel's own magnitude — eight
      // units of the *peak* would let a dark fragment hide a swapped argument.
      const derivativeRow =
        row.op === "getGeometryRoughness" || row.op === "getRoughness";
      const peakTolerance = halfUnit(peak(row.expected)) * 8;
      for (let index = 0; index < count; index++) {
        const actual = row.pixels[index] ?? [],
          reference = row.reference[index] ?? [],
          expected = row.expected[index] ?? [];
        const label = `${row.op} pixel ${String(index)}`;
        for (let c = 0; c < 4; c++) {
          const magnitude = Math.abs(expected[c] ?? 0);
          const tolerance = derivativeRow
            ? peakTolerance
            : halfUnit(magnitude || 1) * 4;
          expect(
            Math.abs((actual[c] ?? 0) - (expected[c] ?? 0)),
            `${label} channel ${String(c)} vs CPU`,
          ).toBeLessThanOrEqual(tolerance);
          expect(
            Math.abs((reference[c] ?? 0) - (expected[c] ?? 0)),
            `${label} channel ${String(c)} r187 vs CPU`,
          ).toBeLessThanOrEqual(tolerance);
        }
        expect(actual, label).toEqual(reference);
      }
    }
  });
}
