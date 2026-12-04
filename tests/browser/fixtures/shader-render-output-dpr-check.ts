import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import {
  RENDER_OUTPUT_CLEAR,
  RENDER_OUTPUT_SWATCHES,
  expectedRenderOutput,
  expectedRenderOutputRow,
  swatchIndex,
} from "./shader-render-output-dpr-expected.mjs";

interface RenderOutputRow {
  path: string;
  dpr: number;
  w: number;
  h: number;
  rect: { x: number; y: number; width: number; height: number };
  ratio: number;
  /** The r187 canvas drawing buffer, in device pixels, when this row rendered. */
  refW: number;
  refH: number;
  /** The fourJS canvas drawing buffer, in device pixels, when this row rendered. */
  nativeW: number;
  nativeH: number;
  /** The clear colour as this backend stored it, three 8-bit channels. */
  clear: number[];
  reference: number[];
  actual: number[];
}

/** A few half-float units of the CPU value, as in the depth checks. */
function halfFloatUnit(value: number): number {
  return 2 ** Math.max(-24, Math.floor(Math.log2(Math.abs(value || 1))) - 10);
}

/** The same, plus half an 8-bit quantisation step for the fourJS readback. */
function byteUnit(value: number): number {
  return halfFloatUnit(value) * 0.75 + 1 / 510;
}

/**
 * Compares r187's `renderOutput` factory and `RenderOutputNode` class against
 * fourJS `shaderRenderOutput` and a renderer-free tone curve, at pixel ratio 2
 * and at pixel ratio 1.
 *
 * The rows exist because #1424 could only credit the class at ratio 1: there the
 * r187 side read black from the second draw on. A black result now fails four
 * ways, so it cannot pass by matching a black clear: the clear colour is never
 * the tone-mapped output, no covered texel may be black or the clear colour on
 * either engine, every covered texel is compared per channel to the CPU curve,
 * and each row must carry both swatches with different values.
 *
 * The `reversed` row is a negative control, not a credit: r187 reads its second
 * argument as the tone operator, so passing the colour space there leaves the
 * node unable to build and r187 writes nothing. The row asserts exactly that,
 * which is what makes a page that swapped the arguments fail.
 */
export function registerShaderRenderOutputDprTest(): void {
  test("renderOutput and RenderOutputNode tone-map the same colour at pixel ratios 1 and 2", async ({
    page,
  }, testInfo) => {
    await loadProbe(
      page,
      "shader-render-output-dpr-page.mjs",
      "[data-shader-render-output-dpr=ready]",
    );
    const gpu = testInfo.project.name === "webgpu";
    const rows = await page.evaluate(
      (g) =>
        (
          window as unknown as {
            shaderRenderOutputDprProbe(
              gpu: boolean,
            ): Promise<RenderOutputRow[]>;
          }
        ).shaderRenderOutputDprProbe(g),
      gpu,
    );
    const label = (row: RenderOutputRow) => `${row.path} dpr ${row.dpr}`;
    expect(rows.length).toBe(6);
    for (const path of ["renderOutput", "RenderOutputNode", "reversed"])
      expect(rows.filter((row) => row.path === path).length, path).toBe(2);

    // Pixel ratio 2 is not skipped, and every pass ran at the ratio it asked
    // for: the r187 renderer reports the ratio it actually holds.
    expect(
      rows.filter((row) => row.dpr === 2).length,
      "pixel ratio 2 rows",
    ).toBe(3);
    for (const row of rows) expect(row.ratio, label(row)).toBe(row.dpr);

    const swatches = [
      expectedRenderOutput(RENDER_OUTPUT_SWATCHES[0]),
      expectedRenderOutput(RENDER_OUTPUT_SWATCHES[1]),
    ];
    expect(swatches[0]).not.toEqual(swatches[1]);
    // Swatch B is the premultiply witness: alpha < 1, so skipping r187's
    // unpremultiply/premultiply pair yields a different RGB. A fixture that
    // only used opaque colours would not catch a fourJS helper that dropped
    // the default `premultipliedAlpha: true` path.
    expect(RENDER_OUTPUT_SWATCHES[0][3]).toBe(1);
    expect(RENDER_OUTPUT_SWATCHES[1][3]).toBeLessThan(1);
    expect(swatches[1][3]).toBe(RENDER_OUTPUT_SWATCHES[1][3]);
    expect(swatches[1].slice(0, 3)).not.toEqual(
      expectedRenderOutput(RENDER_OUTPUT_SWATCHES[1], true, false).slice(0, 3),
    );
    // The whole comparison is void if a tone-mapped swatch equals the colour the
    // target is cleared to: a black clear with a black result would then pass by
    // construction. Both are read from the same module, so making them equal
    // (the usual way this fixture could go vacuous) fails right here.
    for (const swatch of swatches)
      expect(swatch.slice(0, 3), "swatch vs clear").not.toEqual(
        RENDER_OUTPUT_CLEAR.slice(0, 3),
      );
    expect(swatches[0].slice(0, 3)).not.toEqual([0, 0, 0]);
    expect(swatches[1].slice(0, 3)).not.toEqual([0, 0, 0]);

    const credited = rows.filter((row) => row.path !== "reversed");
    expect(credited.length).toBe(4);

    // The ratio must be really applied, not just reported: both drawing
    // buffers are read off the canvases each row rendered into, and the
    // ratio-2 buffers must be exactly twice the ratio-1 ones. A page that
    // only stored the number (or resized one engine but not the other) fails
    // here, on both the WebGL2 and the WebGPU project.
    const bufferAt = (dpr: number) => credited.find((row) => row.dpr === dpr)!;
    const atOneBuffers = bufferAt(1);
    const atTwoBuffers = bufferAt(2);
    for (const key of ["refW", "refH", "nativeW", "nativeH"] as const) {
      const one = atOneBuffers[key];
      expect(
        atTwoBuffers[key],
        `drawing buffer ${key} doubled for pixel ratio 2`,
      ).toBe(one * 2);
      expect(one, `drawing buffer ${key} nonzero`).toBeGreaterThan(0);
    }

    for (const row of credited) {
      const message = label(row);
      const cleared = row.clear.map((v) => v / 255);
      // A tone-mapped swatch is never the clear colour, before any pixel is
      // read: a fixture whose result equalled the clear would be vacuous.
      expect(swatches[0].slice(0, 3), message).not.toEqual(cleared);
      expect(swatches[1].slice(0, 3), message).not.toEqual(cleared);

      const counts = [0, 0];
      for (let by = 0; by < row.h; by++) {
        for (let bx = 0; bx < row.w; bx++) {
          const offset = 4 * (by * row.w + bx);
          const actual = row.actual.slice(offset, offset + 4);
          const reference = row.reference.slice(offset, offset + 4);
          const index = swatchIndex(row, bx, by);
          const where = `${message} texel ${bx},${by}`;
          if (index < 0) {
            // Outside the effect rectangle. fourJS cleared the whole target with
            // the authored colour; r187's target keeps its transparent black.
            expect(actual.slice(0, 3), where).toEqual(row.clear);
            expect(actual[3], where).toBe(255);
            expect(reference, where).toEqual([0, 0, 0, 0]);
            continue;
          }
          counts[index] += 1;
          const expected = expectedRenderOutputRow(row, bx, by)!;
          for (let c = 0; c < 4; c++) {
            expect(
              Math.abs(reference[c] - expected[c]),
              `${where} r187 channel ${c}`,
            ).toBeLessThanOrEqual(halfFloatUnit(expected[c]) * 0.75);
            expect(
              Math.abs(actual[c] / 255 - expected[c]),
              `${where} fourJS channel ${c}`,
            ).toBeLessThanOrEqual(byteUnit(expected[c]));
          }
          // Neither engine may have written black or the clear colour.
          expect(reference.slice(0, 3), where).not.toEqual([0, 0, 0]);
          expect(actual.slice(0, 3), where).not.toEqual([0, 0, 0]);
          expect(reference.slice(0, 3), where).not.toEqual(cleared);
          expect(actual.slice(0, 3), where).not.toEqual(row.clear);
        }
      }
      // Both halves of the rectangle were graded: the row is not one colour.
      expect(counts[0], `${message} left swatch`).toBeGreaterThan(0);
      expect(counts[1], `${message} right swatch`).toBeGreaterThan(0);
    }

    // Both r187 spellings produce the same picture, and pixel ratio does not
    // change a colour that does not depend on it.
    const signature = (row: RenderOutputRow) =>
      `${row.reference.join(",")}|${row.actual.join(",")}`;
    for (const dpr of [2, 1]) {
      const factory = credited.find(
        (row) => row.path === "renderOutput" && row.dpr === dpr,
      )!;
      const klass = credited.find(
        (row) => row.path === "RenderOutputNode" && row.dpr === dpr,
      )!;
      expect(signature(factory), `factory vs class at dpr ${dpr}`).toBe(
        signature(klass),
      );
    }
    const atOne = credited.find((row) => row.dpr === 1)!;
    const atTwo = credited.find((row) => row.dpr === 2)!;
    const sample = (row: RenderOutputRow, swatch: number) => {
      for (let by = 0; by < row.h; by++)
        for (let bx = 0; bx < row.w; bx++)
          if (swatchIndex(row, bx, by) === swatch) {
            const offset = 4 * (by * row.w + bx);
            return row.reference.slice(offset, offset + 4);
          }
      throw new Error("no texel for swatch");
    };
    expect(sample(atTwo, 0), "left swatch at dpr 2").not.toEqual(
      sample(atTwo, 1),
    );
    expect(sample(atOne, 0)).toEqual(sample(atTwo, 0));
    expect(sample(atOne, 1)).toEqual(sample(atTwo, 1));

    // Negative control: r187 with the tone operator and the colour space
    // swapped must not match the CPU tone curve. It does not, because the
    // second parameter is the tone operator, so the node cannot build.
    const [reversedAtTwo, reversedAtOne] = rows.filter(
      (row) => row.path === "reversed",
    );
    expect(reversedAtTwo.dpr).toBe(2);
    expect(reversedAtOne.dpr).toBe(1);
    for (const row of [reversedAtTwo, reversedAtOne]) {
      const message = label(row);
      let mismatched = 0;
      for (let by = row.rect.y; by < row.rect.y + row.rect.height; by++)
        for (let bx = row.rect.x; bx < row.rect.x + row.rect.width; bx++) {
          const offset = 4 * (by * row.w + bx);
          const reference = row.reference.slice(offset, offset + 3);
          const expected = expectedRenderOutputRow(row, bx, by)!;
          const where = `${message} texel ${bx},${by}`;
          // r187's second parameter is the tone operator, so a colour-space
          // string there leaves the node unable to build and the fragment
          // writes black. The credited comparison grades this same texel
          // against the CPU curve, so a page that swapped the arguments fails
          // there by exactly this mismatch.
          expect(reference, where).toEqual([0, 0, 0]);
          for (let c = 0; c < 3; c++)
            if (
              Math.abs(reference[c] - expected[c]) >
              halfFloatUnit(expected[c]) * 0.75
            )
              mismatched += 1;
        }
      expect(mismatched, `${message} differs from the tone curve`).toBe(
        row.rect.width * row.rect.height * 3,
      );
    }
  });
}
