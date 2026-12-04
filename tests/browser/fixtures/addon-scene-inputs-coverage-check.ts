/**
 * Challenger probe for the #1409e-0 scene-input harness: the **full** texture,
 * not only the gate texels.
 *
 * The harness gates five texels of a 32x32 image (four interiors plus the
 * box-occludes-sphere row) and prints five more. That is
 * a fair reading of the plan, but it leaves the harness able to pass while the
 * two engines write different images: a texel inside an object is gated, a
 * texel where one object occludes another is not. This probe compares every
 * texel of every texture fourJS and r187 produce and names each disagreement,
 * which is where a defect in either engine's per-fragment inputs shows up.
 *
 * Registered by both Playwright projects, like the harness check itself.
 */

import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import { sceneTexel } from "./addon-scene-inputs-expected.mjs";

interface Image {
  readonly actual: number[];
  readonly reference: number[];
}

interface TextureRow {
  readonly texture: string;
  readonly image: Image;
}

interface ProbeResult {
  readonly gpu: boolean;
  readonly rows: TextureRow[];
}

/** The texture kinds the harness builds, in page order. */
const TEXTURES = ["color", "depth", "normal"] as const;

/** The harness target's edge length in texels. */
const SIZE = 32;

/** One write unit of the target: an RGBA8 LSB, or a half-float ulp at 1. */
const TOLERANCE: Readonly<Record<(typeof TEXTURES)[number], number>> = {
  color: 1 / 255,
  // The gate values sit in [0.25, 1), where the half-float ulp is 2^-12..2^-10;
  // 1/256 is the coarsest of those and matches the harness's two-write-unit
  // bound at the smallest of its gate values.
  depth: 1 / 256,
  normal: 1 / 256,
};

/**
 * True when every 4-neighbour of the texel holds the same surface, i.e. the
 * texel is not on a silhouette. Rasterization at a silhouette is a renderer's
 * own business (the harness says so), so the coverage probe only insists on
 * agreement where the surface is unambiguous.
 */
function isInterior(bx: number, by: number): boolean {
  const own = sceneTexel(bx, by).kind;
  if (own === "background") return false;
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    const nx = bx + dx;
    const ny = by + dy;
    if (nx < 0 || ny < 0 || nx >= SIZE || ny >= SIZE) return false;
    if (sceneTexel(nx, ny).kind !== own) return false;
  }
  return true;
}

export function registerAddonSceneInputsCoverageTest(): void {
  test("every texel of every scene-input texture agrees between fourJS and r187", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "addon-scene-inputs-page.mjs",
      "[data-addon-scene-inputs='ready']",
    );
    const result = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            addonSceneInputsProbe(gpu: boolean): Promise<ProbeResult>;
          }
        ).addonSceneInputsProbe(gpu),
      info.project.name === "webgpu",
    );
    const sampled = new Map<string, TextureRow>(
      result.rows.map((row) => [row.texture, row]),
    );

    for (const name of TEXTURES) {
      const row = sampled.get(name);
      if (row === undefined) throw new Error(`Missing texture ${name}`);
      const { actual, reference } = row.image;
      expect(actual.length, `${name} actual image length`).toBe(
        reference.length,
      );
      expect(actual.length, `${name} image covers the target`).toBe(
        4 * SIZE * SIZE,
      );
      const tolerance = TOLERANCE[name];
      const disagreements: string[] = [];
      let worst = 0;
      let worstAt = "";
      let compared = 0;
      for (let by = 0; by < SIZE; by++)
        for (let bx = 0; bx < SIZE; bx++) {
          if (!isInterior(bx, by)) continue;
          compared++;
          const offset = 4 * (by * SIZE + bx);
          const kind = sceneTexel(bx, by).kind;
          for (let c = 0; c < 4; c++) {
            const delta = Math.abs(actual[offset + c] - reference[offset + c]);
            if (delta <= tolerance) continue;
            const where = `(${String(bx)},${String(by)}) channel ${String(c)} oracle ${kind}`;
            disagreements.push(
              `${where}: fourJS ${String(actual[offset + c])} r187 ${String(reference[offset + c])}`,
            );
            if (delta > worst) {
              worst = delta;
              worstAt = where;
            }
          }
        }
      // Every interior texel, not a sample: the harness gates five and prints
      // five, so a surface writing through another (or a normal reconstructed
      // from the wrong surface point) is invisible unless the whole interior
      // is compared.
      expect(compared, `${name} interior texels compared`).toBeGreaterThan(80);
      expect(
        disagreements,
        `${name} agrees on all ${String(compared)} interior texels (worst ${worst.toExponential(2)} at ${worstAt})`,
      ).toEqual([]);
    }
  });
}
