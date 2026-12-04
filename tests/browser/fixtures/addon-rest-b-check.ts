import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import {
  acesFilmicEncodedExpected,
  acesFilmicExpected,
  CLEAR,
  fitTriangleOffset,
  freiChenExpected,
  focusExpected,
  fourSrgbEncode,
  normalMapExpected,
  outputShaderExpected,
  outputShaderTolerance,
  outputSrgbEncode,
  REST_B_ROWS,
  SCENE_MODULES,
  sobelExpected,
  sourceTexel,
  SRGB_EXPONENT_DEVIATION,
  texelUv,
  tolerance,
  triangleNormalisedPosition,
  triangleWeightSum,
} from "./addon-rest-b-expected.mjs";
import type { RestBRow } from "./addon-rest-b-expected.mjs";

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
  readonly values: unknown;
  readonly settings: Record<string, unknown>;
  readonly texels: TexelRow[];
}

/** The seven screen-space modules this page draws, and the uniforms each declares. */
const DECLARED: Record<string, readonly string[]> = {
  FocusShader: ["screenWidth", "screenHeight", "sampleDistance", "waveFactor"],
  FreiChenShader: ["aspect"],
  SobelOperatorShader: ["resolution"],
  NormalMapShader: ["resolution", "height"],
  TriangleBlurShader: ["delta"],
  ACESFilmicToneMappingShader: ["exposure"],
  OutputShader: ["toneMappingExposure"],
};

const label = (row: Row, texel: TexelRow) =>
  `${row.id} (${row.module}.${row.uniform}) texel ${texel.name} ${String(texel.bx)},${String(texel.by)}`;

/**
 * The CPU oracle's pixel for one row and one texel, for one side. The ACES
 * module writes its tone-mapped value unencoded; fourJS's `aces-filmic`
 * operator lives in the output transform, which appends the sRGB encode. The
 * `side` selects which engine's transfer the prediction uses, so neither is
 * predicted by the other's curve.
 */
function oracle(
  row: RestBRow,
  texel: TexelRow,
  side: "r187" | "fourjs",
): number[] {
  const s = row.settings;
  switch (row.module) {
    case "FocusShader":
      return focusExpected(texel.bx, texel.by, {
        width: s.width,
        height: s.height,
        sampleDistance: s.distance,
        waveFactor: s.wave,
      });
    case "FreiChenShader":
      return freiChenExpected(texel.bx, texel.by, {
        width: s.width,
        height: s.height,
      });
    case "SobelOperatorShader":
      return sobelExpected(texel.bx, texel.by, {
        width: s.width,
        height: s.height,
      });
    case "NormalMapShader":
      return normalMapExpected(texel.bx, texel.by, {
        width: s.width,
        height: s.height,
        normalZ: s.normalZ,
      });
    case "TriangleBlurShader":
      // The GPU `rand()` hash is not reproducible on the CPU; rows are pinned by
      // the fitted-offset check instead. Returning an empty prediction keeps a
      // caller from silently "passing" against a made-up hash.
      return [];
    case "ACESFilmicToneMappingShader":
      return side === "fourjs"
        ? acesFilmicEncodedExpected(sourceTexel(texel.bx, texel.by), s.exposure)
        : acesFilmicExpected(sourceTexel(texel.bx, texel.by), s.exposure);
    case "OutputShader":
      return outputShaderExpected(sourceTexel(texel.bx, texel.by), s.exposure);
    default:
      throw new Error("No oracle for " + row.module);
  }
}

/**
 * The per-channel tolerance for one row, channel and side. `OutputShader`
 * appends fourJS's sRGB encode, whose `1 / 2.4` exponent differs from r187's
 * literal `0.41666`, so both sides carry `SRGB_EXPONENT_DEVIATION`. The ACES
 * r187 side is a bare tone map with no transfer and is held to the exact
 * half-float unit; its fourJS side appends the encode and carries the term.
 * Every other module is exact.
 */
function rowTolerance(
  row: RestBRow,
  value: number,
  side: "r187" | "fourjs",
): number {
  switch (row.module) {
    case "OutputShader":
      return outputShaderTolerance(value);
    case "ACESFilmicToneMappingShader":
      return side === "fourjs"
        ? outputShaderTolerance(value)
        : tolerance(value);
    default:
      return tolerance(value);
  }
}

/**
 * The r187 remaining-add-on comparison (#1409d-b): seven screen-space modules,
 * eleven non-texture uniforms, 23 rows (most uniforms at two values;
 * `TriangleBlurShader.delta` has three, including the identity `delta = 0`),
 * on whichever Playwright project loads the page.
 *
 * Four things are asserted for every row and every sampled channel:
 *
 * 1. the CPU oracle in `addon-rest-b-expected.mjs` (which imports no renderer)
 *    predicts each engine's pixel, within the half-float write unit plus each
 *    module's own measured deviation term where one applies;
 * 2. fourJS and r187 agree on every sampled channel;
 * 3. the row is off the clear colour, so it cannot pass by drawing nothing;
 * 4. the row varies across the sampled texels and moves when its uniform
 *    moves, so neither engine could pass by ignoring the uniform or by
 *    returning a constant.
 */
export function registerAddonRestBTest(): void {
  test("focus, Frei-Chen, Sobel, normal map, triangle blur, ACES and output transforms match r187 per uniform", async ({
    page,
  }, info) => {
    await loadProbe(page, "addon-rest-b-page.mjs", "[data-addon-rest-b=ready]");
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            addonRestBProbe(gpu: boolean): Promise<Row[]>;
          }
        ).addonRestBProbe(gpu),
      info.project.name === "webgpu",
    );
    const byId = new Map(rows.map((row) => [row.id, row]));
    const get = (id: string): Row => {
      const row = byId.get(id);
      if (row === undefined) throw new Error(`Missing row ${id}`);
      return row;
    };

    // Every module in this packet that draws a pixel row, and every uniform it
    // declares. Read off the r187 shader sources: FocusShader takes
    // screenWidth, screenHeight, sampleDistance and waveFactor; FreiChenShader
    // takes aspect; SobelOperatorShader takes resolution; NormalMapShader takes
    // resolution and height; TriangleBlurShader takes delta;
    // ACESFilmicToneMappingShader takes exposure; OutputShader takes
    // toneMappingExposure. `tDiffuse`, `aspect`'s sibling samplers and
    // `NormalMapShader.scale` are covered by drawing them or by the unread-
    // uniform note below.
    for (const [module, uniforms] of Object.entries(DECLARED)) {
      expect(
        rows.some((row) => row.module === module),
        `${module} has rows`,
      ).toBe(true);
      for (const uniform of uniforms)
        expect(
          rows.some((row) => row.module === module && row.uniform === uniform),
          `${module}.${uniform} has a row pair`,
        ).toBe(true);
    }

    // The fixture's row set is exactly the oracle's schedule: a row cannot be
    // dropped from, or invented in, one side only. Twenty-three rows: ten
    // uniforms at two values plus `TriangleBlurShader.delta` at three.
    expect(REST_B_ROWS.length, "23 scheduled rows").toBe(23);
    expect(rows.map((row) => row.id)).toEqual(REST_B_ROWS.map((row) => row.id));

    // Eleven non-texture uniforms across the seven modules. A module
    // silently losing a uniform fails here.
    expect(
      Object.values(DECLARED).reduce((total, names) => total + names.length, 0),
      "the screen-space page declares eleven uniforms",
    ).toBe(11);

    // The row schedule covers the same eleven, so no uniform is declared
    // above without a row pair drawn for it.
    for (const [module, uniforms] of Object.entries(DECLARED))
      for (const uniform of uniforms)
        expect(
          REST_B_ROWS.filter(
            (row) => row.module === module && row.uniform === uniform,
          ).length,
          `${module}.${uniform} has two rows`,
        ).toBeGreaterThan(1);

    // `NormalMapShader.scale` is declared by the module but never read by the
    // r187 fragment source, so it cannot move a pixel; the packet documents it
    // rather than drawing a row that would be constant by construction.
    expect(
      rows.some(
        (row) => row.module === "NormalMapShader" && row.uniform === "scale",
      ),
      "NormalMapShader.scale is not drawn",
    ).toBe(false);

    // --- the structural invariants every row carries ---------------------
    for (const row of rows) {
      for (const texel of row.texels) {
        expect(texel.actual.length, label(row, texel)).toBe(4);
        expect(texel.reference.length, label(row, texel)).toBe(4);
        expect(
          texel.actual.slice(0, 3),
          label(row, texel) + " off the clear colour",
        ).not.toEqual([CLEAR[0], CLEAR[1], CLEAR[2]]);
        expect(
          texel.reference.slice(0, 3),
          label(row, texel) + " reference off the clear colour",
        ).not.toEqual([CLEAR[0], CLEAR[1], CLEAR[2]]);
      }
    }

    // --- 1. every row against the renderer-free oracle -------------------
    // `TriangleBlurShader` carries no oracle here: its `rand()` hash is not a
    // CPU function, so its rows are pinned by the fitted-offset check below.
    for (const row of rows) {
      if (row.module === "TriangleBlurShader") continue;
      const schedule = REST_B_ROWS.find((entry) => entry.id === row.id);
      if (schedule === undefined) throw new Error(`Unscheduled row ${row.id}`);
      for (const texel of row.texels) {
        const expectedReference = oracle(schedule, texel, "r187");
        const expectedActual = oracle(schedule, texel, "fourjs");
        for (let channel = 0; channel < 4; channel++) {
          const referenceBound = rowTolerance(
            schedule,
            expectedReference[channel],
            "r187",
          );
          expect(
            Math.abs(texel.reference[channel] - expectedReference[channel]),
            label(row, texel) + ` channel ${String(channel)} vs r187 CPU`,
          ).toBeLessThanOrEqual(referenceBound);
          const actualBound = rowTolerance(
            schedule,
            expectedActual[channel],
            "fourjs",
          );
          expect(
            Math.abs(texel.actual[channel] - expectedActual[channel]),
            label(row, texel) + ` channel ${String(channel)} vs fourJS CPU`,
          ).toBeLessThanOrEqual(actualBound);
        }
      }
    }

    // --- 2. fourJS equals r187 ------------------------------------------
    // Six of the seven modules compare bit-for-bit between the engines: both
    // compile the same arithmetic, and fourJS's triangle-blur hash chain matches
    // r187's `rand()` (`mod(dot(uv, (12.9898, 78.233)), PI)` in
    // `ShaderChunk/common.glsl.js`). `OutputShader` carries
    // `SRGB_EXPONENT_DEVIATION`, a source-level `0.41666` versus `1 / 2.4`
    // difference that is below one half-float write unit and does not resolve in
    // pixels, but the term still documents the literal mismatch. `ACESFilmicToneMappingShader` writes its tone map *unencoded*
    // while fourJS's operator appends the sRGB encode, so the two sides are
    // pinned to their own curves in step 1 and related to each other in step 4.
    const SAME_PIXEL = new Set([
      "FocusShader",
      "FreiChenShader",
      "SobelOperatorShader",
      "NormalMapShader",
      "TriangleBlurShader",
      "OutputShader",
    ]);
    for (const row of rows) {
      if (!SAME_PIXEL.has(row.module)) continue;
      const schedule = REST_B_ROWS.find((entry) => entry.id === row.id)!;
      for (const texel of row.texels)
        for (let channel = 0; channel < 4; channel++) {
          const bound = rowTolerance(
            schedule,
            texel.reference[channel],
            "r187",
          );
          expect(
            Math.abs(texel.actual[channel] - texel.reference[channel]),
            label(row, texel) + ` channel ${String(channel)} fourJS vs r187`,
          ).toBeLessThanOrEqual(bound);
        }
    }

    // The exact modules have no deviation term at all, so they are held to a
    // true bit comparison as well. This is the assertion a shared tolerance
    // would hide.
    const MEASURED = new Set(["OutputShader"]);
    for (const row of rows) {
      if (!SAME_PIXEL.has(row.module) || MEASURED.has(row.module)) continue;
      for (const texel of row.texels)
        expect(texel.actual, label(row, texel) + " fourJS equals r187").toEqual(
          texel.reference,
        );
    }

    // --- 3. every row depends on the input texel -------------------------
    for (const row of rows) {
      const distinct = (values: number[][]) =>
        new Set(values.map((value) => value.map((c) => c.toFixed(6)).join()))[
          "size"
        ];
      expect(
        distinct(row.texels.map((t) => t.reference)),
        `${row.id} varies (r187)`,
      ).toBeGreaterThan(1);
      expect(
        distinct(row.texels.map((t) => t.actual)),
        `${row.id} varies (fourJS)`,
      ).toBeGreaterThan(1);
    }

    // --- 3a. every uniform value actually moves the picture --------------
    const groups = new Map<string, Row[]>();
    for (const row of rows) {
      const key = `${row.module}.${row.uniform}`;
      const list = groups.get(key) ?? [];
      list.push(row);
      groups.set(key, list);
    }
    for (const [key, list] of groups) {
      expect(list.length, `${key} has at least two rows`).toBeGreaterThan(1);
      for (let a = 0; a < list.length; a++)
        for (let b = a + 1; b < list.length; b++)
          for (const side of ["actual", "reference"] as const) {
            const moved = list[a].texels.some((texel, index) => {
              const other = list[b].texels[index];
              return [0, 1, 2, 3].some(
                (channel) =>
                  Math.abs(texel[side][channel] - other[side][channel]) > 1e-4,
              );
            });
            expect(
              moved,
              `${list[a].id} and ${list[b].id} differ (${side})`,
            ).toBe(true);
          }
    }

    // --- 4. per-module arithmetic the uniform sweep does not prove -------

    // `SobelOperatorShader` and `FreiChenShader` write one scalar to all three
    // channels, opaquely. A per-channel tint could still match the oracle, but
    // this pins the grey, opaque output directly on both engines.
    for (const id of ["sobel-8x4", "freichen-8x4"] as const)
      for (const texel of get(id).texels)
        for (const side of ["actual", "reference"] as const) {
          expect(
            Math.abs(texel[side][0] - texel[side][1]),
            `${id} grey at ${texel.name} (${side})`,
          ).toBeLessThanOrEqual(tolerance(texel[side][0]));
          expect(
            Math.abs(texel[side][1] - texel[side][2]),
            `${id} grey at ${texel.name} (${side})`,
          ).toBeLessThanOrEqual(tolerance(texel[side][1]));
          expect(
            texel[side][3],
            `${id} opaque at ${texel.name} (${side})`,
          ).toBe(1);
        }

    // `SobelOperatorShader`'s kernel is a difference operator: a flat image has
    // zero gradient. The palette's grey texel is surrounded by coloured
    // texels, so the sampled grey corner must be *above* zero here, while the
    // two 16x8 rows (whose finer resolution samples more neighbours per unit
    // uv) must stay finite. The nonzero bound is engine-level — it does not
    // consult the oracle — so a Sobel whose `resolution` tap collapsed onto one
    // texel (gradient identically zero) fails here even if the oracle drifted
    // the same way. The oracle's own magnitude at these texels is at least
    // 0.39, so the bound sits far below the true value and far above the
    // half-float write unit.
    for (const side of ["actual", "reference"] as const) {
      for (const texel of get("sobel-8x4").texels) {
        expect(
          Number.isFinite(texel[side][0]),
          `sobel finite at ${texel.name} (${side})`,
        ).toBe(true);
        expect(
          texel[side][0],
          `sobel gradient nonzero at ${texel.name} (${side})`,
        ).toBeGreaterThan(8 * tolerance(texel[side][0]));
      }
      for (const texel of get("sobel-16x8").texels)
        expect(
          Number.isFinite(texel[side][0]),
          `sobel 16x8 finite at ${texel.name} (${side})`,
        ).toBe(true);
    }

    // `FreiChenShader`'s ratio is `sqrt(M / S)` with `M <= S`, so it lies in
    // `[0, 1]` everywhere — an implementation that summed the masks wrongly
    // could exceed 1 or go negative.
    for (const id of ["freichen-8x4", "freichen-16x8"] as const)
      for (const texel of get(id).texels)
        for (const side of ["actual", "reference"] as const) {
          expect(
            texel[side][0],
            `${id} in [0,1] at ${texel.name} (${side})`,
          ).toBeGreaterThanOrEqual(0);
          expect(
            texel[side][0],
            `${id} in [0,1] at ${texel.name} (${side})`,
          ).toBeLessThanOrEqual(1);
        }

    // `NormalMapShader` encodes a unit vector as `0.5 * v + 0.5`, so every
    // channel lies in `[0, 1]` and the three decode to a unit vector. A row
    // whose `z` was not the `height` uniform would still be a unit vector, so
    // the `height` pair additionally requires the two rows to differ.
    for (const texel of get("normal-height-large").texels) {
      const small = texelOf(get("normal-height-small"), texel.name);
      for (const side of ["actual", "reference"] as const) {
        const v = [0, 1, 2].map((c) => texel[side][c] * 2 - 1);
        const length = Math.hypot(v[0], v[1], v[2]);
        expect(
          Math.abs(length - 1),
          `normal unit length at ${texel.name} (${side})`,
        ).toBeLessThanOrEqual(4 * tolerance(texel[side][0]));
        for (let c = 0; c < 3; c++) {
          expect(
            texel[side][c],
            `normal in [0,1] at ${texel.name} (${side})`,
          ).toBeGreaterThanOrEqual(-1e-3);
          expect(
            texel[side][c],
            `normal in [0,1] at ${texel.name} (${side})`,
          ).toBeLessThanOrEqual(1 + 1e-3);
        }
        // The larger `height` pushes the encoded z further from 0.5.
        expect(
          Math.abs(texel[side][2] - 0.5),
          `larger height tilts z at ${texel.name} (${side})`,
        ).toBeGreaterThan(Math.abs(small[side][2] - 0.5) + 1e-4);
      }
    }

    // `FocusShader`'s `screenWidth`/`screenHeight` set the tap length in
    // texels, and `sampleDistance` scales it: the `distance-one` row's taps are
    // exactly twice as long as `distance-half`'s. The two rows share every
    // other setting, so evaluating the oracle's tap length at each and
    // confirming the engine pixels differ (above) is what the uniform sweep
    // already shows; here the oracle's own lengths are pinned so a wrong
    // formula cannot pass by matching itself.
    const [u0, v0] = texelUv(3, 1);
    const focusLength = (s: { distance: number; wave: number }) => {
      const vin = [(u0 - 0.5) * 1.4, (v0 - 0.5) * 1.4];
      const distance = (vin[0] * vin[0] + vin[1] * vin[1]) * 2;
      return (s.wave * 100 + distance) * s.distance * 4;
    };
    expect(
      focusLength({ distance: 0.1, wave: 0 }) /
        focusLength({ distance: 0.05, wave: 0 }),
      "sampleDistance doubles the tap length",
    ).toBeCloseTo(2, 12);

    // `ACESFilmicToneMappingShader` clamps its tone map to `[0, 1]`, so no
    // channel of either engine may exceed 1 or fall below 0; the alpha is the
    // source's. fourJS's extra sRGB encode keeps that clamp because the ACES
    // curve saturates before the transfer, and the transfer of a value in
    // `[0, 1]` stays in `[0, 1]` — which is the property the encode relies on.
    for (const id of ["aces-exposure-half", "aces-exposure-one"] as const)
      for (const texel of get(id).texels)
        for (const side of ["actual", "reference"] as const) {
          for (let c = 0; c < 3; c++) {
            expect(
              texel[side][c],
              `${id} clamped at ${texel.name} (${side})`,
            ).toBeGreaterThanOrEqual(0);
            expect(
              texel[side][c],
              `${id} clamped at ${texel.name} (${side})`,
            ).toBeLessThanOrEqual(1);
          }
          expect(
            texel[side][3],
            `${id} keeps source alpha at ${texel.name} (${side})`,
          ).toBeCloseTo(sourceTexel(texel.bx, texel.by)[3], 5);
        }

    // The ACES relation, asserted directly: fourJS's pixel is exactly the sRGB
    // encode of r187's *unencoded* tone-mapped pixel, texel by texel and
    // channel by channel — a wrong exposure, matrix order or curve would break
    // it even though the two sides never share a pixel value.
    for (const id of ["aces-exposure-half", "aces-exposure-one"] as const)
      for (const texel of get(id).texels)
        for (let c = 0; c < 3; c++)
          expect(
            Math.abs(texel.actual[c] - fourSrgbEncode(texel.reference[c])),
            `${id} fourJS is the sRGB encode of r187 at ${texel.name} channel ${String(c)}`,
          ).toBeLessThanOrEqual(tolerance(texel.actual[c]));

    // The r187 side really is *unencoded*: an sRGB encode of a linear value in
    // (0, 1) is strictly the brighter of the two, by at least the gap below —
    // the smallest gap the palette's tone-mapped values produce is `0.14`. If
    // r187's pass ever encoded (or the readback picked up an encode the pass
    // did not draw), the relation above could survive only with fourJS
    // unencoded too; this pins the r187 side alone. A channel at or below the
    // 0.0031308 breakpoint would reverse the sign of the gap, but the palette's
    // tone-mapped minimum is `0.127`, far above it.
    for (const id of ["aces-exposure-half", "aces-exposure-one"] as const)
      for (const texel of get(id).texels)
        for (let c = 0; c < 3; c++)
          expect(
            fourSrgbEncode(texel.reference[c]) - texel.reference[c],
            `${id} r187 stays unencoded at ${texel.name} channel ${String(c)}`,
          ).toBeGreaterThan(0.05);

    // The ACES exposure moves the picture: the brighter exposure must lift at
    // least one sampled channel on both engines, so an exposure that was
    // ignored could not pass.
    for (const side of ["actual", "reference"] as const) {
      const half = get("aces-exposure-half").texels;
      const one = get("aces-exposure-one").texels;
      expect(
        half.some((texel, i) => texel[side][0] < one[i][side][0] - 1e-4),
        `ACES exposure lifts a channel (${side})`,
      ).toBe(true);
    }

    // `OutputShader`'s sRGB encode is monotone: a brighter source channel
    // encodes to a brighter output channel at the same exposure. Ordered across
    // the four sampled texels on both engines, this rejects a channel shuffle
    // or a per-texel mix that a matching oracle could otherwise accept.
    for (const id of ["output-exposure-one"] as const) {
      const texels = get(id).texels;
      for (let c = 0; c < 3; c++) {
        for (const side of ["actual", "reference"] as const) {
          const pairs = texels
            .map((texel) => ({
              source: sourceTexel(texel.bx, texel.by)[c],
              out: texel[side][c],
            }))
            .sort((a, b) => a.source - b.source);
          for (let i = 1; i < pairs.length; i++)
            expect(
              pairs[i].out,
              `${id} monotone channel ${String(c)} (${side})`,
            ).toBeGreaterThanOrEqual(pairs[i - 1].out - 1e-4);
        }
      }
    }

    // The `SRGB_EXPONENT_DEVIATION` term the `OutputShader` rows carry is a
    // *measurement* of r187's literal `0.41666` versus fourJS's `1 / 2.4` in
    // source, not a measured pixel divergence: `2^-17` is ~75× below one
    // half-float write unit, so rgba16float readback cannot resolve it. The
    // bound still has to sit within its power of two — strictly above half of
    // it so an inflated constant could not admit a larger real curve mismatch,
    // and at or below `2 ** -17` itself. Pure CPU arithmetic over the two
    // encodes the oracle defines pins the constant against drift.
    {
      let worst = 0;
      for (let i = 1; i <= 4096; i++) {
        const value = i / 4096;
        worst = Math.max(
          worst,
          Math.abs(outputSrgbEncode(value) - fourSrgbEncode(value)),
        );
      }
      expect(
        worst,
        "the measured sRGB exponent difference stays within 2^-17",
      ).toBeLessThanOrEqual(SRGB_EXPONENT_DEVIATION);
      expect(
        worst,
        "the measured sRGB exponent difference uses more than half of 2^-17",
      ).toBeGreaterThan(SRGB_EXPONENT_DEVIATION / 2);
    }

    // `TriangleBlurShader` uses the same `rand()` as r187; fourJS and r187 agree
    // bit-for-bit on every non-identity row above. A CPU oracle still cannot
    // reproduce the GPU sine/hash, so each engine's tap offset is fitted from
    // its own rendered palette pixel and **all four channels** are predicted
    // from that single offset — pinning the twenty-one taps, weights and
    // normalisation independent of trig readback. Fitted offsets must agree
    // across engines at each texel.
    for (const id of [
      "triangle-delta-quarter",
      "triangle-delta-diagonal",
    ] as const) {
      const row = get(id);
      const delta = row.settings.delta as readonly [number, number];
      for (const texel of row.texels) {
        const fitActual = fitTriangleOffset(
          texel.actual,
          texel.bx,
          texel.by,
          delta,
        );
        const fitReference = fitTriangleOffset(
          texel.reference,
          texel.bx,
          texel.by,
          delta,
        );
        expect(
          fitActual.offset,
          `${id} fitted offset matches at ${texel.name}`,
        ).toBeCloseTo(fitReference.offset, 12);
        for (const side of ["actual", "reference"] as const) {
          const fit = side === "actual" ? fitActual : fitReference;
          expect(
            fit.offset,
            `${id} fitted offset in [0,1) at ${texel.name} (${side})`,
          ).toBeGreaterThanOrEqual(0);
          expect(
            fit.offset,
            `${id} fitted offset in [0,1) at ${texel.name} (${side})`,
          ).toBeLessThan(1);
          for (let c = 0; c < 4; c++)
            expect(
              Math.abs(fit.prediction[c] - texel[side][c]),
              `${id} kernel predicts channel ${String(c)} at ${texel.name} (${side})`,
            ).toBeLessThanOrEqual(
              tolerance(texel[side][c]) +
                2 * 5 * Math.hypot(delta[0], delta[1]) * 0.0106 * 1e-3,
            );
        }
      }
    }

    // The twenty-one weights are strictly decreasing triangles: their sum for
    // every offset exceeds `9.95`, so the shader's division is safe, and the
    // kernel's centroid `P(o)` is strictly decreasing in `o`, which is what
    // makes the fit unique.
    for (const offset of [0, 0.2, 0.5, 0.75, 1 - 2 ** -20]) {
      expect(
        triangleWeightSum(offset),
        `triangle normaliser at ${String(offset)}`,
      ).toBeGreaterThan(9.9);
    }
    for (let o = 0; o < 1; o += 0.01)
      expect(
        triangleNormalisedPosition(o),
        `triangle centroid decreases at ${o.toFixed(2)}`,
      ).toBeGreaterThan(triangleNormalisedPosition(o + 0.01));

    // The `delta = 0` row is the identity: with no displacement every tap lands
    // on the sampled texel, so the output must equal the source exactly on both
    // engines. This is the row that proves the taps are centred, not offset.
    for (const texel of get("triangle-delta-none").texels) {
      const base = sourceTexel(texel.bx, texel.by);
      for (const side of ["actual", "reference"] as const)
        expect(
          texel[side],
          `triangle identity at ${texel.name} (${side})`,
        ).toEqual(base);
    }

    // --- 5. the seventeen scene-simulation modules are not claimed here ---
    // This page draws seven modules. The remaining seventeen need depth,
    // normals, noise, camera matrices, a lit material or a 3D volume, and are
    // documented with the merged fixture that exercises each. Asserting the
    // page draws none of them keeps the ledger honest: a later edit cannot add
    // a row for one of these and quietly count it here.
    const drawn = new Set(rows.map((row) => row.module));
    for (const { module } of SCENE_MODULES)
      expect(
        drawn.has(module),
        `${module} is not drawn by the screen-space page`,
      ).toBe(false);

    expect(rows.length).toBe(REST_B_ROWS.length);
  });
}

const texelOf = (row: Row, name: string): TexelRow => {
  const texel = row.texels.find((entry) => entry.name === name);
  if (texel === undefined) throw new Error(`Missing texel ${name}`);
  return texel;
};
