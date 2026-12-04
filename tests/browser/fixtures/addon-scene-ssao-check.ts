import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import { CLEAR } from "./addon-scene-inputs-expected.mjs";
import {
  ROWS,
  analyticEligible,
  TEXELS,
  POISSON_MEASURED_DELTA,
  engineTolerance,
  expected,
  singleSurfaceFootprint,
  tolerance,
} from "./addon-scene-ssao-expected.mjs";

interface TexelRow {
  readonly name: string;
  readonly bx: number;
  readonly by: number;
  readonly actual: number[];
  readonly reference: number[];
}

interface Row {
  readonly id: string;
  readonly module: string;
  readonly uniform: string;
  readonly values: readonly number[];
  readonly settings: Record<string, number>;
  readonly texels: TexelRow[];
}

interface Images {
  readonly depth: number[];
  readonly normal: number[];
  readonly colour: number[];
}

interface ProbeResult {
  readonly rows: Row[];
  readonly images: Images;
}

const SIDES = ["actual", "reference"] as const;

const label = (row: Row, texel: TexelRow) =>
  `${row.id} (${row.module}.${row.uniform}) texel ${texel.name} ${String(texel.bx)},${String(texel.by)}`;

/**
 * The r187 scene-input add-on comparison for `SSAOShader` and
 * `PoissonDenoiseShader` (#1409e-4): eight rows over the shared 32×32 harness's
 * colour, window-depth and packed-normal textures, drawn by fourJS's native
 * passes and by the r187 modules on whichever Playwright project loads the
 * page, against the renderer-free CPU oracle in
 * `addon-scene-ssao-expected.mjs`.
 *
 * Per row and texel the check asserts:
 *
 * 1. **the CPU oracle** predicts each engine's pixel — first from the engine's
 *    own texture values (input-exact, four half-float write units) and then
 *    from the analytic scene alone, so a shader that reads a different depth
 *    or normal than the harness rendered cannot hide inside the tolerance;
 * 2. **fourJS equals r187** within one half-float write unit: both sides
 *    sample the same harness values, so only float32 association can differ;
 * 3. the row is **off the clear colour** on both engines, so neither can pass
 *    by drawing nothing;
 * 4. the row is **not constant** across the sampled gate texels on either
 *    engine, and its uniform actually **moves** the picture between the row
 *    pair on both engines;
 * 5. the harness textures the rows consume **agree between the engines** at
 *    the sampled texels, which is what makes (2) a statement about the shader.
 */
export function registerAddonSceneSsaoTest(): void {
  test("SSAO and Poisson denoise match r187 per uniform on the scene-input harness", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "addon-scene-ssao-page.mjs",
      "[data-addon-scene-ssao='ready']",
    );
    const result = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            addonSceneSsaoProbe(gpu: boolean): Promise<ProbeResult>;
          }
        ).addonSceneSsaoProbe(gpu),
      info.project.name === "webgpu",
    );
    const rows = result.rows;
    expect(rows.map((row) => row.id)).toEqual(ROWS.map((row) => row.id));

    // The packet's two modules, each uniform at a row pair.
    const modules = new Set(rows.map((row) => row.module));
    expect([...modules].sort()).toEqual(["PoissonDenoiseShader", "SSAOShader"]);
    const pairs = new Map<string, Row[]>();
    for (const row of rows) {
      const key = `${row.module}.${row.uniform}`;
      const list = pairs.get(key) ?? [];
      list.push(row);
      pairs.set(key, list);
    }
    for (const [key, list] of pairs)
      expect(list.length, `${key} has a row pair`).toBeGreaterThanOrEqual(2);

    // Both engines were handed one image set (see the page), so a
    // fourJS-vs-r187 row measures the shader, not the harness's two depth
    // copies.
    expect(result.images.colour.length).toBe(32 * 32 * 3);
    expect(result.images.depth.length).toBe(32 * 32);
    expect(result.images.normal.length).toBe(32 * 32 * 3);

    let worst = { delta: 0, where: "" };
    for (const row of rows) {
      const schedule = ROWS.find((entry) => entry.id === row.id);
      if (schedule === undefined) throw new Error(`Unscheduled row ${row.id}`);
      for (const texel of row.texels) {
        expect(texel.actual.length, label(row, texel)).toBe(4);
        expect(texel.reference.length, label(row, texel)).toBe(4);

        for (const side of SIDES) {
          expect(
            texel[side][3],
            `${label(row, texel)} alpha (${side})`,
          ).toBeCloseTo(1, 6);
          expect(
            [texel[side][0], texel[side][1], texel[side][2]],
            `${label(row, texel)} off the clear colour (${side})`,
          ).not.toEqual([CLEAR[0], CLEAR[1], CLEAR[2]]);
        }

        // SSAO writes one scalar into all three channels; Poisson keeps the
        // filtered colour, so only SSAO's greyness is asserted.
        if (row.module === "SSAOShader")
          for (const side of SIDES)
            for (let channel = 1; channel < 3; channel++)
              expect(
                Math.abs(texel[side][channel] - texel[side][0]),
                `${label(row, texel)} grey channel ${String(channel)} (${side})`,
              ).toBeLessThanOrEqual(1e-5);

        const analytic = expected(schedule, texel.bx, texel.by);
        const inputExact = expected(
          schedule,
          texel.bx,
          texel.by,
          result.images,
        );
        if (analytic === null || inputExact === null)
          throw new Error(
            `${label(row, texel)}: the oracle discards this texel`,
          );

        // The analytic field is only what both engines rasterised where the
        // row's gather stays on one surface (see `analyticEligible`); the
        // engine-against-engine and input-exact rows carry the rest.
        const comparisons: [string, readonly number[], readonly number[]][] = [
          ["r187 vs input-exact CPU", texel.reference, inputExact],
          ["fourJS vs input-exact CPU", texel.actual, inputExact],
          ["fourJS vs r187", texel.actual, texel.reference],
          ...(analyticEligible(schedule, texel.bx, texel.by)
            ? ([
                ["fourJS vs analytic CPU", texel.actual, analytic],
                ["r187 vs analytic CPU", texel.reference, analytic],
              ] as [string, readonly number[], readonly number[]][])
            : []),
        ];
        for (const [what, pixels, prediction] of comparisons)
          for (let channel = 0; channel < 3; channel++) {
            const delta = Math.abs(pixels[channel] - prediction[channel]);
            if (delta > worst.delta)
              worst = { delta, where: `${label(row, texel)} ${what}` };
            // Engine against engine: the write unit, except where a Poisson
            // gather interpolates the packed normal across a silhouette —
            // a backend's own filter arithmetic, documented on
            // POISSON_MEASURED_DELTA. A single-surface footprint never relaxes.
            const bound =
              what === "fourJS vs r187"
                ? row.module === "PoissonDenoiseShader" &&
                  !singleSurfaceFootprint(texel.bx, texel.by)
                  ? POISSON_MEASURED_DELTA
                  : engineTolerance(prediction[channel])
                : tolerance(prediction[channel]);
            expect(
              delta,
              `${label(row, texel)} channel ${String(channel)} ${what}`,
            ).toBeLessThanOrEqual(bound);
          }
      }
    }
    console.log(
      `worst #1409e-4 comparison delta ${worst.delta.toExponential(3)} at ${worst.where}`,
    );

    // --- non-constancy: a row that returns one value everywhere compares
    // nothing.
    for (const row of rows)
      for (const side of SIDES) {
        const distinct = new Set(
          row.texels.map(
            (texel) =>
              `${texel[side][0].toFixed(5)},${texel[side][1].toFixed(5)},${texel[side][2].toFixed(5)}`,
          ),
        );
        expect(
          distinct.size,
          `${row.id} varies across gates (${side})`,
        ).toBeGreaterThan(1);
      }

    // --- every uniform value actually moves the picture ------------------
    for (const [key, list] of pairs)
      for (let a = 0; a < list.length; a++)
        for (let b = a + 1; b < list.length; b++)
          for (const side of SIDES) {
            const moved = list[a].texels.some((texel, index) =>
              [0, 1, 2].some(
                (channel) =>
                  Math.abs(
                    texel[side][channel] - list[b].texels[index][side][channel],
                  ) > 1e-4,
              ),
            );
            expect(
              moved,
              `${list[a].id} and ${list[b].id} differ (${side}) for ${key}`,
            ).toBe(true);
          }

    // The sampled texels are exactly the harness's object gates, in order.
    expect(
      rows[0].texels.map((texel) => [texel.name, texel.bx, texel.by]),
    ).toEqual(TEXELS.map(({ name, bx, by }) => [name, bx, by]));
  });
}
