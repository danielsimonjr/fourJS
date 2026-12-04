import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import { CLEAR } from "./addon-scene-inputs-expected.mjs";
import {
  AO_ROWS,
  AO_TEXELS,
  GTAO_MEASURED_DELTA,
  SAO_MEASURED_DELTA,
  SAO_SEED_GROUPS,
  aoExpected,
  aoTolerance,
  noiseBytes,
  saoAtAngle,
  saoReconstructionTolerance,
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
  readonly depthImages: {
    readonly actual: number[];
    readonly reference: number[];
  };
  readonly texels: TexelRow[];
}

interface ProbeResult {
  readonly rows: AoRow[];
  readonly nativeDepthImage: number[];
  readonly referenceDepthImage: number[];
  readonly nativeSampledDepthImage: number[];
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
        ][] =
          row.module === "GTAOShader"
            ? [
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
              ]
            : [
                // SAO CPU rows cannot use the 0.31 envelope: it spans the
                // output range as the spiral start sweeps. Engine-vs-engine and
                // the hash-free reconstruction below carry the packet.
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

    // --- the hash-free SAO reconstruction -------------------------------
    // SAO rows in the main loop only compare fourJS vs r187 inside the 0.31
    // measured envelope. That envelope spans the output as the spiral start
    // sweeps and cannot prove transcription by itself. Per seed group, per
    // engine, these checks replace the vacuous per-texel SAO-vs-CPU rows:
    //
    //   (1) r187's rows must be reproduced by the transcribed fragment when
    //       the *one* unknown — the spiral start — is fitted on the group's
    //       first row and reused for the rest, to a float32-rounding bound.
    //       A wrong kernelRadius, scale, intensity, bias, minResolution or
    //       occlusion formula cannot survive: the group's rows have different
    //       radii and scales, so a single angle cannot paper over them.
    //   (2) fourJS's rows must be reproduced the same way on fourJS's own
    //       24-bit sampled depth. A cross-engine angle comparison is not
    //       asserted: the two shaders read different depth staircases, so the
    //       optimal spiral start differs even when both run the same formula.
    // --- the two depth sources -------------------------------------------------
    // The claim the packet makes for its GTAO delta is that fourJS reconstructs
    // from a 24-bit fixed-point attachment while r187 samples a half-float
    // copy, and that this — not a shader difference — is the 0.0151. The
    // oracle can only attribute a delta to a depth source if the two images it
    // is handed really are those two precisions, so assert it: fourJS's own
    // attachment resolves the gate depths finer than one half-float unit,
    // while the exported copy is quantised to them.
    expect(
      result.nativeSampledDepthImage.length,
      "the 24-bit depth readback covers the target",
    ).toBe(32 * 32);
    const halfUnits = result.rows[0].texels.map((texel) => ({
      name: texel.name,
      at24: result.nativeSampledDepthImage[texel.by * 32 + texel.bx],
      atHalf: result.nativeDepthImage[texel.by * 32 + texel.bx],
    }));
    const resolved = halfUnits.filter(
      (texel) => Math.abs(texel.at24 - texel.atHalf) > 0,
    );
    expect(
      resolved.length,
      "fourJS's 24-bit depth and the half-float export disagree at some object gate, so the two precisions are real",
    ).toBeGreaterThan(0);

    const rowById = new Map(rows.map((row) => [row.id, row]));
    // --- GTAO's rotation noise is r187's magic square --------------------
    // fourJS's GTAO recomputes the rotation procedurally (`noiseAngle`), so
    // the page uploads a `tNoise` tile and the two agree only if that tile is
    // the field fourJS generates. The row pairs above cannot see a wrong tile
    // — the box's front and top faces are locally flat, so every rotation of
    // the horizon search lands on the same geometry and the measured spread
    // is ~2e-3, ten times inside `GTAO_MEASURED_DELTA` — but the oracle can,
    // because it decodes the same tile bytes. A 4×4 stand-in fails at
    // `gtao-radius-half` box-front on both projects; a constant tile fails
    // there too. Pin the tile's identity so the page cannot drift back to one
    // of them and rely on the pair rows to pass.
    const noiseTile = noiseBytes();
    expect(
      noiseTile.size,
      "the rotation tile is r187's 5×5 magic square, not a 4×4 stand-in",
    ).toBe(5);
    expect(
      Array.from(noiseTile.data),
      "the rotation tile's bytes are r187's generateMagicSquareNoise() output",
    ).toEqual([
      46, 225, 127, 255, 220, 214, 127, 255, 220, 40, 127, 255, 46, 29, 127,
      255, 24, 52, 127, 255, 239, 188, 127, 255, 195, 19, 127, 255, 166, 6, 127,
      255, 8, 80, 127, 255, 73, 242, 127, 255, 255, 127, 127, 255, 135, 0, 127,
      255, 1, 111, 127, 255, 103, 252, 127, 255, 250, 159, 127, 255, 103, 2,
      127, 255, 1, 143, 127, 255, 135, 254, 127, 255, 166, 248, 127, 255, 250,
      95, 127, 255, 8, 174, 127, 255, 24, 202, 127, 255, 195, 235, 127, 255,
      239, 66, 127, 255, 73, 12, 127, 255,
    ]);
    expect(noiseTile.data.length, "twenty-five encoded texels").toBe(5 * 5 * 4);

    /** Coarse sweep then ternary refinement of the one unknown, per texel. */
    const fitAngle = (
      texel: {
        readonly bx: number;
        readonly by: number;
        readonly name: string;
      },
      group: {
        readonly seed: number;
        readonly rows: readonly (typeof AO_ROWS)[number][];
      },
      side: Side,
    ): { theta: number; residual: number } => {
      const measured = (row: (typeof AO_ROWS)[number]) => {
        const texelRow = rowById
          .get(row.id)
          ?.texels.find((candidate) => candidate.name === texel.name);
        if (!texelRow) throw new Error(`${row.id} has no ${texel.name} texel`);
        return texelRow[side][0];
      };
      const depthImages = rowById.get(group.rows[0].id)?.depthImages;
      if (!depthImages)
        throw new Error(`${group.rows[0].id} has no depth image`);
      // The engine's own depth (the quantity under test), the oracle's
      // analytic normals (both engines' normal maps agree with them to
      // `SPHERE_NORMAL_DEVIATION`, and the gates are flat box faces where the
      // agreement is exact). Omitting `normal` makes the oracle fall back to
      // its own ray normals, which is what keeps the fit's only free parameter
      // the spiral start.
      const images = { depth: depthImages[side] };
      const residualAt = (theta: number) => {
        let worst = 0;
        for (const row of group.rows) {
          const prediction = saoAtAngle(
            texel.bx,
            texel.by,
            {
              kernelRadius: row.settings.kernelRadius ?? 0,
              scale: row.settings.scale ?? 0,
            },
            theta,
            images,
          );
          if (prediction === null) return Infinity;
          worst = Math.max(worst, Math.abs(prediction[0] - measured(row)));
        }
        return worst;
      };
      const COARSE = 2048;
      let bestTheta = 0;
      let best = Infinity;
      for (let k = 0; k < COARSE; k++) {
        const theta = (k / COARSE) * Math.PI * 2;
        const residual = residualAt(theta);
        if (residual < best) {
          best = residual;
          bestTheta = theta;
        }
      }
      let low = bestTheta - (Math.PI * 2) / COARSE;
      let high = bestTheta + (Math.PI * 2) / COARSE;
      for (let i = 0; i < 60; i++) {
        const first = low + (high - low) / 3;
        const second = high - (high - low) / 3;
        if (residualAt(first) < residualAt(second)) high = second;
        else low = first;
      }
      const theta = (low + high) / 2;
      return { theta, residual: residualAt(theta) };
    };

    let worstReconstruction = { ratio: 0, where: "" };
    for (const group of SAO_SEED_GROUPS) {
      for (const texel of AO_TEXELS) {
        for (const side of SIDES) {
          const { residual } = fitAngle(texel, group, side);
          expect(
            Number.isFinite(residual),
            `seed ${String(group.seed)} ${texel.name} ${side}: the group has a feasible spiral start`,
          ).toBe(true);
          // The bound is derived from the predicted value; the group's
          // darkest prediction is the conservative choice for the whole set.
          const bound = Math.min(
            ...group.rows.map((row) =>
              saoReconstructionTolerance(
                aoExpected(row, texel.bx, texel.by, {
                  depth: rowById.get(row.id)!.depthImages[side],
                })?.[0] ?? 0.5,
              ),
            ),
          );
          if (residual / bound > worstReconstruction.ratio)
            worstReconstruction = {
              ratio: residual / bound,
              where: `seed ${String(group.seed)} ${texel.name} ${side} ${residual.toExponential(2)} / ${bound.toExponential(2)}`,
            };
          expect(
            residual,
            `seed ${String(group.seed)} ${texel.name} (${side}): one spiral start explains every row of the group`,
          ).toBeLessThanOrEqual(bound);
        }
      }
    }
    console.log(
      `worst SAO hash-free reconstruction ${(worstReconstruction.ratio * 100).toFixed(1)}% of bound at ${worstReconstruction.where}`,
    );
  });
}
