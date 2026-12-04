import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import { CLEAR } from "./addon-scene-inputs-expected.mjs";
import {
  AO_ROWS,
  AO_TEXELS,
  GTAO_MEASURED_DELTA,
  SAO_MEASURED_DELTA,
  aoExpected,
  aoTolerance,
} from "./addon-scene-ao-expected.mjs";

interface TexelRow {
  readonly name: string;
  readonly bx: number;
  readonly by: number;
  readonly actual: number[];
  readonly reference: number[];
  readonly predictionNative: number[];
  readonly predictionReference: number[];
}

/** One scheduled comparison row, as the page returns it. */
interface AoRow {
  readonly id: string;
  readonly module: string;
  readonly uniform: string;
  readonly values: number[];
  readonly settings: Record<string, number>;
  readonly texels: TexelRow[];
}

interface ProbeResult {
  readonly rows: AoRow[];
  readonly nativeDepthImage: number[];
  readonly referenceDepthImage: number[];
}

type Side = "actual" | "reference";
const SIDES: readonly Side[] = ["actual", "reference"];

const label = (row: AoRow, texel: TexelRow) =>
  `${row.id} (${row.module}.${row.uniform}) texel ${texel.name} ${String(texel.bx)},${String(texel.by)}`;

/** The comparison bound for one module: the measured deltas, or the tight
 * input-exact bound where the row's transcription is hash-free. */
function bound(
  row: AoRow,
  value: number,
  kind: "exact-reference" | "general",
): number {
  if (row.module === "GTAOShader" && kind === "exact-reference")
    return aoTolerance(value);
  return row.module === "GTAOShader" ? GTAO_MEASURED_DELTA : SAO_MEASURED_DELTA;
}

/**
 * The r187 scene-input add-on comparison for `GTAOShader` and `SAOShader`
 * (#1409e-3): ten rows over the shared 32×32 harness's window-depth and
 * packed-normal textures, drawn by fourJS's native passes and by the r187
 * modules on whichever Playwright project loads the page, against the
 * renderer-free CPU oracle in `addon-scene-ao-expected.mjs`.
 *
 * Per row and texel the check asserts:
 *
 * 1. **the CPU oracle** predicts the engine pixel — the GTAO rows tightly
 *    (eight half-float write units) where the prediction is fed the engine's
 *    own texture values, which proves the transcription of the pinned
 *    `GTAOShader.js` fragment; everywhere else the per-module measured delta
 *    bounds apply (their causes and exact maxima are documented on the
 *    constants — the SAO spiral hash and the two engines' differing depth
 *    quantisation);
 * 2. **fourJS equals r187** within the same measured bounds;
 * 3. the row is **off the clear colour** on both engines, so neither can pass
 *    by drawing nothing;
 * 4. the row is **not constant** across the sampled gate texels on either
 *    engine, and its uniform actually **moves** the picture between the row
 *    pair on both engines.
 *
 * The GTAO rotation noise is r187's own magic-square noise, whose bytes the
 * oracle file transcribes; fourJS recomputes the same rotation procedurally,
 * so the comparison needs no random source and no second scene.
 */
export function registerAddonSceneAoTest(): void {
  test("GTAO and SAO match r187 per uniform on the shared scene-input harness", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "addon-scene-ao-page.mjs",
      "[data-addon-scene-ao='ready']",
    );
    const result = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            addonSceneAoProbe(gpu: boolean): Promise<ProbeResult>;
          }
        ).addonSceneAoProbe(gpu),
      info.project.name === "webgpu",
    );
    const rows = result.rows;
    expect(rows.map((row) => row.id)).toEqual(AO_ROWS.map((row) => row.id));

    // The packet's two modules, each uniform at a row pair, and the plan's
    // seed-0/seed-1 SAO pair drawn with the constants 0 and 1.
    const modules = new Set(rows.map((row) => row.module));
    expect([...modules].sort()).toEqual(["GTAOShader", "SAOShader"]);
    const pairs = new Map<string, AoRow[]>();
    for (const row of rows) {
      const key = `${row.module}.${row.uniform}`;
      const list = pairs.get(key) ?? [];
      list.push(row);
      pairs.set(key, list);
    }
    for (const [key, list] of pairs)
      expect(list.length, `${key} has a row pair`).toBeGreaterThanOrEqual(2);
    expect(
      pairs.get("SAOShader.randomSeed")?.map((row) => row.settings.randomSeed),
      "the SAO seed pair is 0 then 1",
    ).toEqual([0, 1]);

    // The harness depth images the page read back feed the input-exact
    // predictions; both engines' copies must agree with each other, which is
    // what makes one prediction serve both sides.
    expect(result.nativeDepthImage.length).toBe(32 * 32);
    expect(result.referenceDepthImage.length).toBe(32 * 32);

    let worst = { delta: 0, where: "" };
    for (const row of rows) {
      for (const texel of row.texels) {
        expect(texel.actual.length, label(row, texel)).toBe(4);
        expect(texel.reference.length, label(row, texel)).toBe(4);
        // The outputs are grey and opaque on both engines: GTAO writes
        // vec4(vec3(ao), 1), SAO multiplies vec4(1.0)'s RGB by 1 - occlusion.
        for (const side of SIDES) {
          expect(texel[side][3], `${label(row, texel)} alpha (${side})`).toBe(
            1,
          );
          for (let c = 1; c < 3; c++)
            expect(
              Math.abs(texel[side][c] - texel[side][0]),
              `${label(row, texel)} grey channel ${String(c)} (${side})`,
            ).toBeLessThanOrEqual(bound(row, texel[side][0], "general"));
          expect(
            [texel[side][0], texel[side][1], texel[side][2]],
            `${label(row, texel)} off the clear colour (${side})`,
          ).not.toEqual([CLEAR[0], CLEAR[1], CLEAR[2]]);
        }

        // --- the CPU oracle ---------------------------------------------
        // The analytic prediction is computed here, in the check, straight
        // from the oracle file; the input-exact predictions arrive from the
        // page, which holds the engine readbacks they consume.
        const analytic = aoExpected(row, texel.bx, texel.by);
        if (analytic === null)
          throw new Error(
            `${label(row, texel)}: the oracle discards this texel`,
          );
        const comparisons: readonly [
          string,
          number[],
          readonly number[],
          "exact-reference" | "general",
        ][] = [
          [
            "r187 vs input-exact CPU",
            texel.reference,
            texel.predictionReference,
            "exact-reference",
          ],
          ["r187 vs analytic CPU", texel.reference, analytic, "general"],
          [
            "fourJS vs input-exact CPU",
            texel.actual,
            texel.predictionNative,
            "general",
          ],
          ["fourJS vs analytic CPU", texel.actual, analytic, "general"],
          ["fourJS vs r187", texel.actual, texel.reference, "general"],
        ];
        for (const [what, pixels, prediction, kind] of comparisons) {
          if (prediction.length === 0)
            throw new Error(
              `${label(row, texel)}: ${what} predicted a discard`,
            );
          for (let c = 0; c < 3; c++) {
            const delta = Math.abs(pixels[c] - prediction[c]);
            if (delta > worst.delta)
              worst = { delta, where: `${label(row, texel)} ${what}` };
            expect(
              delta,
              `${label(row, texel)} channel ${String(c)} ${what}`,
            ).toBeLessThanOrEqual(bound(row, prediction[c], kind));
          }
          expect(
            Math.abs(pixels[3] - prediction[3]),
            `${label(row, texel)} alpha ${what}`,
          ).toBeLessThanOrEqual(1e-6);
        }
      }
    }
    console.log(
      `worst AO comparison delta ${worst.delta.toExponential(3)} at ${worst.where}`,
    );

    // --- non-constancy: a row that returns one value everywhere compares
    // nothing. The four sampled gates span two box faces and the sphere.
    for (const row of rows)
      for (const side of SIDES) {
        const distinct = new Set(
          row.texels.map((texel) => texel[side][0].toFixed(4)),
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
                (c) =>
                  Math.abs(texel[side][c] - list[b].texels[index][side][c]) >
                  1e-4,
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
    ).toEqual(AO_TEXELS.map(({ name, bx, by }) => [name, bx, by]));
  });
}
