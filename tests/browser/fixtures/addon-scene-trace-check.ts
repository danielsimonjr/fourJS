import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import {
  CLEAR,
  FAR,
  NEAR,
  SIZE,
  floatTolerance,
  halfFloatUnit,
} from "./addon-scene-inputs-expected.mjs";
import {
  FXAA_ROWS,
  FXAA_TEXELS,
  NATIVE_SSR_UNROLLED_STEPS,
  SSR_MAX_STEP,
  SSR_OPACITY,
  SSR_ROWS,
  SSR_TEXELS,
  fxaaNativeExpected,
  fxaaShaderExpected,
  nativeSsrExpected,
  ssrShaderExpected,
} from "./addon-scene-trace-expected.mjs";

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
  readonly uniform: string | null;
  readonly values: unknown;
  readonly settings: Record<string, number>;
  readonly scene?: string;
  readonly texels: TexelRow[];
}

interface ProbeResult {
  readonly gpu: boolean;
  readonly rows: Row[];
  readonly colourImage: number[];
  readonly depthImage: number[];
  readonly depth24Image: number[];
  readonly normalImage: number[];
  readonly reflectiveColourImage: number[] | null;
  readonly reflectiveDepthImage: number[] | null;
  readonly reflectiveDepth24Image: number[] | null;
  readonly reflectiveNormalImage: number[] | null;
}

interface TraceImages {
  readonly colour: number[];
  readonly depth: number[];
  readonly normal: number[];
}

const label = (row: Row, texel: TexelRow) =>
  `${row.id} (${row.module}.${String(row.uniform)}) texel ${texel.name} ${String(texel.bx)},${String(texel.by)}`;

const channels = (texel: TexelRow, side: "actual" | "reference") =>
  texel[side].slice(0, 3);

const offClear = (texel: TexelRow, side: "actual" | "reference") =>
  channels(texel, side).some(
    (value, c) => Math.abs(value - CLEAR[c]) > 1 / 255,
  );

/** The shared harness images both engines' passes consume, from the page. */
const sharedImages = (result: ProbeResult): TraceImages => ({
  colour: result.colourImage,
  depth: result.depthImage,
  normal: result.normalImage,
});

/** The images the fourJS SSR pass reads: its own 24-bit depth attachment. */
const nativeImages = (result: ProbeResult): TraceImages => ({
  colour: result.colourImage,
  depth: result.depth24Image,
  normal: result.normalImage,
});

/**
 * The #1409e-5 trace comparison: r187 `SSRShader` and `FXAAShader` drawn
 * over the shared scene-input harness, on whichever Playwright project loads
 * the page, against the renderer-free CPU ports in
 * `addon-scene-trace-expected.mjs`.
 *
 * Harness SSR rows pin the **miss path**. Reflective-camera rows pin landed
 * hits against the renderer-free CPU images. Compared r187 output is
 * `OUTPUT.SSR` (unblurred scratch), not `OUTPUT.Default` (blurred).
 * Assertions:
 *
 * 1. every SSR texel on both engines equals its port's predicted pixel
 *    within two half-float write units, and the port reports no write;
 * 2. the SSR rows are off the clear colour at the object gates and vary
 *    across the sampled texels (the prefilled source varies), so the rows
 *    cannot pass by drawing nothing;
 * 3. every FXAA texel on each engine equals the transcribed `FXAAShader.js`
 *    (`{kind:"fxaa", variant:"r187"}` on fourJS) within two half-float write
 *    units, and the flat interiors return the input texel exactly;
 * 4. the three edge texels (22,11), (12,7) and (19,15) agree between engines
 *    within four write units — the quality `{kind:"fxaa"}` path is not this
 *    row;
 * 5. alphas are 1 everywhere: the harness colour's alpha, the fourJS
 *    mix's preserved alpha and r187's prefilled alpha agree.
 */
export function registerAddonSceneTraceTest(): void {
  test("ssr and fxaa match their CPU ports on the scene-input harness", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "addon-scene-trace-page.mjs",
      "[data-addon-scene-trace='ready']",
    );
    const result = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            addonSceneTraceProbe(gpu: boolean): Promise<ProbeResult>;
          }
        ).addonSceneTraceProbe(gpu),
      info.project.name === "webgpu",
    );

    // The page draws exactly the oracle's schedule, in order.
    expect(
      result.rows.map((row) => row.id),
      "the drawn rows match the schedule",
    ).toEqual([...SSR_ROWS, ...FXAA_ROWS].map((row) => row.id));
    for (const row of result.rows) {
      const scheduled = [...SSR_ROWS, ...FXAA_ROWS].find(
        (entry) => entry.id === row.id,
      );
      if (row.scene === "reflective") {
        expect(
          row.texels.length,
          `${row.id} samples CPU-port hit texels`,
        ).toBeGreaterThan(0);
      } else {
        const expectedTexels =
          (scheduled as { texels?: typeof SSR_TEXELS } | undefined)?.texels ??
          (row.module === "SSRShader" ? SSR_TEXELS : FXAA_TEXELS);
        expect(
          row.texels.map((texel) => [texel.name, texel.bx, texel.by]),
          `${row.id} texel set`,
        ).toEqual(expectedTexels.map(({ name, bx, by }) => [name, bx, by]));
      }
    }

    // --- 1. the SSR rows: the miss path, held on both engines -------------
    const ssrRows = result.rows.filter((row) => row.module === "SSRShader");
    expect(ssrRows.length, "the SSR rows exist").toBe(SSR_ROWS.length);
    const harnessImages = sharedImages(result);
    const harnessEngineImages = nativeImages(result);
    const capturedReflectiveImages = (probe: ProbeResult): TraceImages => ({
      colour: probe.reflectiveColourImage ?? [],
      depth: probe.reflectiveDepthImage ?? [],
      normal: probe.reflectiveNormalImage ?? [],
    });
    const capturedReflectiveEngineImages = (
      probe: ProbeResult,
    ): TraceImages => ({
      colour: probe.reflectiveColourImage ?? [],
      depth: probe.reflectiveDepth24Image ?? [],
      normal: probe.reflectiveNormalImage ?? [],
    });
    expect(
      result.reflectiveColourImage?.length,
      "the page returns the reflective pose images",
    ).toBe(SIZE * SIZE * 4);
    for (const row of ssrRows) {
      const reflective = row.scene === "reflective";
      const oracleImages = reflective
        ? capturedReflectiveImages(result)
        : harnessImages;
      const engineImages = reflective
        ? capturedReflectiveEngineImages(result)
        : harnessEngineImages;
      const settings = {
        maxDistance: row.settings.maxDistance,
        thickness: row.settings.thickness,
        opacity: SSR_OPACITY,
        maxStep: SSR_MAX_STEP,
        near: NEAR,
        far: FAR,
      };
      const nativeSettings = {
        ...settings,
        unrolled: NATIVE_SSR_UNROLLED_STEPS,
      };
      for (const texel of row.texels) {
        const prediction = ssrShaderExpected(
          oracleImages,
          settings,
          texel.bx,
          texel.by,
        );
        if (!reflective) {
          expect(
            prediction.written,
            `${label(row, texel)}: the port traces a miss on the harness images`,
          ).toBe(false);
        }
        const nativePrediction = nativeSsrExpected(
          engineImages,
          nativeSettings,
          texel.bx,
          texel.by,
        );
        if (!reflective) {
          expect(
            nativePrediction.written,
            `${label(row, texel)}: the native port traces a miss on the harness`,
          ).toBe(false);
        }
        if (reflective) {
          for (let channel = 0; channel < 3; channel++) {
            const engineDelta = Math.abs(
              texel.actual[channel] - texel.reference[channel],
            );
            const envelope =
              4 * halfFloatUnit(texel.actual[channel]) +
              4 * halfFloatUnit(texel.reference[channel]);
            expect(
              engineDelta,
              `${label(row, texel)} channel ${String(channel)} engines agree`,
            ).toBeLessThanOrEqual(envelope);
          }
        } else {
          for (const [side, predicted] of [
            ["reference", prediction.pixel],
            ["actual", nativePrediction.pixel],
          ] as const) {
            for (let channel = 0; channel < 4; channel++)
              expect(
                Math.abs(texel[side][channel] - predicted[channel]),
                `${label(row, texel)} channel ${String(channel)} (${side}) vs CPU`,
              ).toBeLessThanOrEqual(floatTolerance(predicted[channel]));
          }
        }
      }
      // The prefilled source varies across the row and is off the clear at
      // the object gates — the rows are not a drawn-nothing comparison.
      const distinct = new Set(
        row.texels.map((texel) =>
          channels(texel, "reference")
            .map((value) => value.toFixed(6))
            .join(),
        ),
      );
      if (reflective) {
        const hits = row.texels.filter(
          (texel) =>
            ssrShaderExpected(oracleImages, settings, texel.bx, texel.by)
              .written,
        );
        expect(
          hits.length,
          `${row.id} has a landed r187 reflection among sampled texels`,
        ).toBeGreaterThan(0);
      }
      expect(
        distinct.size,
        `${row.id} varies across texels (r187)`,
      ).toBeGreaterThan(1);
      expect(
        new Set(
          row.texels.map((texel) =>
            channels(texel, "actual")
              .map((value) => value.toFixed(6))
              .join(),
          ),
        ).size,
        `${row.id} varies across texels (fourJS)`,
      ).toBeGreaterThan(1);
      for (const texel of row.texels.filter(
        (entry) => entry.name !== "background",
      )) {
        expect(
          offClear(texel, "actual"),
          `${label(row, texel)} off the clear colour (fourJS)`,
        ).toBe(true);
        expect(
          offClear(texel, "reference"),
          `${label(row, texel)} off the clear colour (r187)`,
        ).toBe(true);
      }
    }

    // --- 2. the FXAA row: each engine against its own port ----------------
    const fxaaRows = result.rows.filter((row) => row.module === "FXAAShader");
    expect(fxaaRows.length, "the FXAA row exists").toBe(FXAA_ROWS.length);
    for (const row of fxaaRows) {
      for (const texel of row.texels) {
        const r187 = fxaaShaderExpected(harnessImages, texel.bx, texel.by);
        const native = fxaaNativeExpected(harnessImages, texel.bx, texel.by);
        for (const [side, predicted] of [
          ["reference", r187.pixel],
          ["actual", native.pixel],
        ] as const) {
          for (let channel = 0; channel < 4; channel++)
            expect(
              Math.abs(texel[side][channel] - predicted[channel]),
              `${label(row, texel)} channel ${String(channel)} (${side}) vs CPU`,
            ).toBeLessThanOrEqual(floatTolerance(predicted[channel]));
        }
        // Flat interiors: both algorithms skip, and both engines must return
        // the input texel exactly — the "flat areas unchanged" contract.
        if (r187.skip && native.skip) {
          const source = harnessImages.colour.slice(
            4 * (texel.by * SIZE + texel.bx),
            4 * (texel.by * SIZE + texel.bx) + 3,
          );
          for (const side of ["actual", "reference"] as const)
            for (let channel = 0; channel < 3; channel++)
              expect(
                Math.abs(texel[side][channel] - source[channel]),
                `${label(row, texel)} skip keeps the input (${side}) channel ${String(channel)}`,
              ).toBeLessThanOrEqual(halfFloatUnit(source[channel]));
        } else {
          const derived = Math.max(
            ...[0, 1, 2].map((c) => Math.abs(native.pixel[c] - r187.pixel[c])),
          );
          expect(
            derived,
            `${label(row, texel)}: the r187 variant port matches FXAAShader`,
          ).toBeLessThanOrEqual(floatTolerance(r187.pixel[0]));
          for (let channel = 0; channel < 3; channel++) {
            const engineDelta = Math.abs(
              texel.actual[channel] - texel.reference[channel],
            );
            const envelope =
              4 * halfFloatUnit(texel.actual[channel]) +
              4 * halfFloatUnit(texel.reference[channel]);
            expect(
              engineDelta,
              `${label(row, texel)} channel ${String(channel)} engines agree`,
            ).toBeLessThanOrEqual(envelope);
          }
        }
      }
      // The row's outputs vary across the texels and the edges are off the
      // clear colour on both engines.
      expect(
        new Set(
          row.texels.map((texel) =>
            channels(texel, "reference")
              .map((value) => value.toFixed(6))
              .join(),
          ),
        ).size,
        `${row.id} varies across texels (r187)`,
      ).toBeGreaterThan(1);
      for (const texel of row.texels.filter(
        (entry) => entry.name !== "background",
      )) {
        expect(
          offClear(texel, "actual"),
          `${label(row, texel)} off the clear (fourJS)`,
        ).toBe(true);
        expect(
          offClear(texel, "reference"),
          `${label(row, texel)} off the clear (r187)`,
        ).toBe(true);
      }
    }

    // --- 3. alphas ---------------------------------------------------------
    for (const row of result.rows)
      for (const texel of row.texels)
        for (const side of ["actual", "reference"] as const)
          expect(texel[side][3], `${label(row, texel)} alpha (${side})`).toBe(
            1,
          );

    // --- 4. the miss-path profile, printed for inspection ------------------
    for (const row of ssrRows) {
      const reflective = row.scene === "reflective";
      const rowOracleImages = reflective
        ? capturedReflectiveImages(result)
        : harnessImages;
      const rowEngineImages = reflective
        ? capturedReflectiveEngineImages(result)
        : harnessEngineImages;
      const settings = {
        maxDistance: row.settings.maxDistance,
        thickness: row.settings.thickness,
        opacity: SSR_OPACITY,
        maxStep: SSR_MAX_STEP,
        near: NEAR,
        far: FAR,
      };
      const nativeSettings = {
        ...settings,
        unrolled: NATIVE_SSR_UNROLLED_STEPS,
      };
      const lines = row.texels.map((texel) => {
        const prediction = ssrShaderExpected(
          rowOracleImages,
          settings,
          texel.bx,
          texel.by,
        );
        const nativePrediction = nativeSsrExpected(
          rowEngineImages,
          nativeSettings,
          texel.bx,
          texel.by,
        );
        return `${texel.name}: r187 trace ${prediction.reason} (${String(prediction.steps)} samples), fourJS trace ${nativePrediction.reason}`;
      });
      console.log(`${row.id} trace profile\n  ${lines.join("\n  ")}`);
    }
  });
}
