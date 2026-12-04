import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import { CLEAR, SIZE } from "./addon-scene-inputs-expected.mjs";
import {
  ROWS,
  analyticEligible,
  TEXELS,
  engineTolerance,
  expected,
  halfFloatOf,
  ssaoThresholdMargins,
  tolerance,
} from "./addon-scene-ssao-expected.mjs";
import type { SsaoSettings } from "./addon-scene-ssao-expected.d.mts";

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
  readonly clearTexel: { actual: number[]; reference: number[] };
  readonly frame?: { actual: number[]; reference: number[] };
}

interface Images {
  readonly depth: number[];
  readonly normal: number[];
  readonly colour: number[];
}

interface ProbeResult {
  readonly rows: Row[];
  readonly images: Images;
  readonly nativeColour: number[];
  readonly referenceColour: number[];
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
 *    the sampled texels, which is what makes (2) a statement about the shader;
 * 6. the two engines' harness **colour images agree byte for byte** (the dof2
 *    page's gate), since each side filters its own colour render;
 * 7. the **clear-depth corner** pins each engine's background arm — `vec4(1)`
 *    for `SSAOShader` on both sides; `PoissonDenoiseShader` **discards** on
 *    both sides so the cleared destination (the harness clear colour) survives
 *    — and the SSAO rows' kernel samples re-derive the schedule's promised
 *    1e-4 threshold margin. SSAO's whole-image fourJS-vs-r187 walk skips only
 *    texels whose harness depth is the clear value.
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

    // The engine-against-engine rows implicitly assume both sides read one
    // harness picture. Depth and normal are literally shared (the page uploads
    // fourJS's readback to both), but each engine filters its own colour
    // render, so the two colour images are compared byte for byte — the same
    // gate the dof2 page runs — before any engine delta means anything.
    expect(result.nativeColour.length).toBe(32 * 32 * 4);
    expect(result.referenceColour.length).toBe(32 * 32 * 4);
    expect(
      result.nativeColour,
      "the two engines' harness colour images agree byte for byte",
    ).toEqual(result.referenceColour);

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

        // The clear-depth corner pins each engine's background arm, which the
        // gate list excludes. `SSAOShader` writes exactly `vec4(1)` there on
        // both engines. `PoissonDenoiseShader` discards on both engines —
        // r187's `if (depth == 1. || dot(n,n) == 0.) discard` and fourJS
        // `output.coverage` — so the destination clear colour survives.
        const clear = row.clearTexel;
        if (row.module === "SSAOShader")
          for (const side of SIDES)
            expect(clear[side], `${row.id} clear-depth arm (${side})`).toEqual([
              1, 1, 1, 1,
            ]);
        else {
          const discarded = [
            halfFloatOf(CLEAR[0]),
            halfFloatOf(CLEAR[1]),
            halfFloatOf(CLEAR[2]),
            1,
          ];
          expect(
            clear.actual,
            `${row.id} clear-depth discard (fourJS destination)`,
          ).toEqual(discarded);
          expect(
            clear.reference,
            `${row.id} clear-depth discard (r187 destination)`,
          ).toEqual(discarded);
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
            const bound =
              what === "fourJS vs r187"
                ? engineTolerance(prediction[channel])
                : tolerance(prediction[channel]);
            expect(
              delta,
              `${label(row, texel)} channel ${String(channel)} ${what}`,
            ).toBeLessThanOrEqual(bound);
          }

        // The row schedule promises that every sampled kernel sample's
        // linear-depth gap sits at least 1e-4 from both thresholds. Re-derive
        // that margin from the oracle here instead of trusting the sentence: a
        // sample sitting on a threshold flips the occlusion count between the
        // engines for a rounding-sized reason. Both sides sample the shared
        // half-float depth copy; the SSAO frame comparison below guards the
        // whole image, not only these gates.
        if (row.module === "SSAOShader") {
          const ssaoSettings: SsaoSettings = {
            kernelRadius: schedule.settings.kernelRadius,
            minDistance: schedule.settings.minDistance,
            maxDistance: schedule.settings.maxDistance,
          };
          const margins = ssaoThresholdMargins(
            texel.bx,
            texel.by,
            ssaoSettings,
          );
          if (margins === null)
            throw new Error(
              `${label(row, texel)}: the oracle takes the background arm here`,
            );
          for (const [below, above] of margins)
            expect(
              Math.min(Math.abs(below), Math.abs(above)),
              `${label(row, texel)} threshold margin`,
            ).toBeGreaterThanOrEqual(1e-4);
        }
      }

      if (row.module === "SSAOShader") {
        const frame = row.frame;
        if (frame === undefined)
          throw new Error(`${row.id}: SSAO rows must return the full frame`);
        expect(frame.actual.length, `${row.id} frame length`).toBe(
          4 * SIZE * SIZE,
        );
        expect(frame.reference.length, `${row.id} frame reference length`).toBe(
          4 * SIZE * SIZE,
        );
        expect(
          result.images.depth[0],
          `${row.id}: excluded corner (0,0) is clear-depth`,
        ).toBeCloseTo(1, 5);
        for (const texel of TEXELS)
          expect(
            Math.abs(result.images.depth[texel.by * SIZE + texel.bx] - 1),
            `${row.id} gate ${texel.name} is not clear-depth`,
          ).toBeGreaterThan(1e-3);
        const occupiedKeys = new Set<string>();
        let skipped = 0;
        for (let by = 0; by < SIZE; by++)
          for (let bx = 0; bx < SIZE; bx++) {
            const depth = result.images.depth[by * SIZE + bx];
            if (Math.abs(depth - 1) <= 1e-5) {
              skipped += 1;
              continue;
            }
            const offset = 4 * (by * SIZE + bx);
            occupiedKeys.add(
              `${frame.actual[offset].toFixed(5)},${frame.actual[offset + 1].toFixed(5)},${frame.actual[offset + 2].toFixed(5)}`,
            );
            for (const side of SIDES) {
              const pixel = frame[side];
              expect(
                [pixel[offset], pixel[offset + 1], pixel[offset + 2]],
                `${row.id} frame (${String(bx)},${String(by)}) off the clear (${side})`,
              ).not.toEqual([CLEAR[0], CLEAR[1], CLEAR[2]]);
            }
            for (let channel = 0; channel < 3; channel++) {
              const ref = frame.reference[offset + channel];
              const delta = Math.abs(frame.actual[offset + channel] - ref);
              expect(
                delta,
                `${row.id} frame (${String(bx)},${String(by)}) channel ${String(channel)} fourJS vs r187`,
              ).toBeLessThanOrEqual(engineTolerance(ref));
            }
          }
        expect(
          skipped,
          `${row.id}: skipped texels are the clear-depth region, not the whole frame`,
        ).toBeGreaterThan(0);
        expect(skipped).toBeLessThan(SIZE * SIZE);
        expect(
          occupiedKeys.size,
          `${row.id} SSAO frame varies off the clear-depth region`,
        ).toBeGreaterThan(1);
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
            if (list[a].module === "SSAOShader") {
              const left = list[a].frame;
              const right = list[b].frame;
              if (left === undefined || right === undefined)
                throw new Error(`${key}: SSAO pair is missing a whole frame`);
              let frameMoved = false;
              for (let by = 0; by < SIZE && !frameMoved; by++)
                for (let bx = 0; bx < SIZE; bx++) {
                  if (Math.abs(result.images.depth[by * SIZE + bx] - 1) <= 1e-5)
                    continue;
                  const offset = 4 * (by * SIZE + bx);
                  if (
                    [0, 1, 2].some(
                      (channel) =>
                        Math.abs(
                          left[side][offset + channel] -
                            right[side][offset + channel],
                        ) > 1e-4,
                    )
                  ) {
                    frameMoved = true;
                    break;
                  }
                }
              expect(
                frameMoved,
                `${list[a].id} and ${list[b].id} whole-image SSAO differs (${side}) for ${key}`,
              ).toBe(true);
            }
          }

    // The sampled texels are exactly the harness's object gates, in order.
    expect(
      rows[0].texels.map((texel) => [texel.name, texel.bx, texel.by]),
    ).toEqual(TEXELS.map(({ name, bx, by }) => [name, bx, by]));
  });
}
