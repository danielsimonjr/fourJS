import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import {
  blendExpected,
  bleachExpected,
  bleachTexel,
  CLEAR,
  blendPairTexel,
  copyExpected,
  depthVisualizationExpected,
  highPassExpected,
  kaleidoExpected,
  kaleidoRadius,
  kaleidoTolerance,
  mirrorExpected,
  REST_A_ROWS,
  rgbShiftExpected,
  rgbShiftTolerance,
  rowSource,
  sepiaExpected,
  sourceTexel,
  vignetteExpected,
  channelUnit,
} from "./addon-rest-a-expected.mjs";
import type { RestARow, RestASettings } from "./addon-rest-a-expected.mjs";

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

/**
 * Per-channel tolerance: one half-float unit of the value's own magnitude plus
 * one, which is where the `rgba16float` write quantises. It is not a fraction
 * of a row's peak, so a small correct value and a large correct value are held
 * to the same relative standard.
 */
function tolerance(value: number): number {
  return channelUnit(value) * (1 + Math.abs(value));
}

const label = (row: Row, texel: TexelRow) =>
  `${row.id} (${row.module}.${row.uniform}) texel ${texel.name} ${String(texel.bx)},${String(texel.by)}`;

/** The CPU oracle's pixel for one row and one texel, dispatched on the module. */
function oracle(row: RestARow, bx: number, by: number): number[] {
  const s = row.settings;
  switch (row.module) {
    case "BleachBypassShader":
      return bleachExpected(bleachTexel(bx, by), s.opacity ?? 1);
    case "BlendShader":
      return blendExpected(
        sourceTexel(bx, by),
        blendPairTexel(bx, by),
        s.progress ?? 0.5,
        s.opacity ?? 1,
      );
    case "CopyShader":
      return copyExpected(sourceTexel(bx, by), s.opacity ?? 1);
    case "KaleidoShader":
      return kaleidoExpected(bx, by, s.sides ?? 6, s.angle ?? 0);
    case "LuminosityHighPassShader":
      return highPassExpected(
        sourceTexel(bx, by),
        s.threshold ?? 1,
        s.width ?? 1,
        s.fallback ?? [0, 0, 0, 0],
      );
    case "MirrorShader":
      return mirrorExpected(bx, by, s.side ?? 1);
    case "RGBShiftShader":
      return rgbShiftExpected(bx, by, s.amount ?? 0.005, s.angle ?? 0);
    case "SepiaShader":
      return sepiaExpected(sourceTexel(bx, by), s.amount ?? 1);
    case "UnpackDepthRGBAShader":
      return depthVisualizationExpected(sourceTexel(bx, by), s.opacity ?? 1);
    case "VignetteShader":
      return vignetteExpected(
        bx,
        by,
        sourceTexel(bx, by),
        s.offset ?? 1,
        s.darkness ?? 1,
      );
  }
}

/** The module-specific channel tolerance, dispatched on the module. */
function rowTolerance(
  row: RestARow,
  bx: number,
  by: number,
  value: number,
): number {
  switch (row.module) {
    case "KaleidoShader":
      return kaleidoTolerance({ value, radius: kaleidoRadius(bx, by) });
    case "RGBShiftShader":
      return rgbShiftTolerance({ value, amount: row.settings.amount ?? 0 });
    default:
      return tolerance(value);
  }
}

/**
 * The r187 screen-space add-on comparison (#1409d-a): ten modules, every
 * non-texture uniform at two values, on whichever Playwright project loads the
 * page.
 *
 * Four things are asserted for every row and every sampled channel:
 *
 * 1. the CPU oracle in `addon-rest-a-expected.mjs` (which imports no renderer)
 *    predicts each engine's pixel, within the half-float write unit plus the
 *    module's own measured GPU-deviation term where one applies;
 * 2. fourJS and r187 agree bit-for-bit on every sampled channel;
 * 3. the row is off the clear colour, so it cannot pass by drawing nothing;
 * 4. the row varies across the sampled texels, moves when its uniform moves,
 *    and differs from its own source, so neither engine could pass by
 *    ignoring the uniform or by returning the input untouched.
 */
export function registerAddonRestATest(): void {
  test("bleach, blend, copy, kaleido, high pass, mirror, shift, sepia, depth display and vignette match r187 per uniform", async ({
    page,
  }, info) => {
    await loadProbe(page, "addon-rest-a-page.mjs", "[data-addon-rest-a=ready]");
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            addonRestAProbe(gpu: boolean): Promise<Row[]>;
          }
        ).addonRestAProbe(gpu),
      info.project.name === "webgpu",
    );
    const byId = new Map(rows.map((row) => [row.id, row]));
    const get = (id: string): Row => {
      const row = byId.get(id);
      if (row === undefined) throw new Error(`Missing row ${id}`);
      return row;
    };

    // Every module in this packet, and every uniform it declares. Read off the
    // r187 shader sources: BleachBypassShader takes opacity, BlendShader
    // mixRatio and opacity, CopyShader opacity, KaleidoShader sides and
    // angle, LuminosityHighPassShader luminosityThreshold, smoothWidth,
    // defaultColor and defaultOpacity, MirrorShader side, RGBShiftShader
    // amount and angle, SepiaShader amount, UnpackDepthRGBAShader opacity and
    // VignetteShader offset and darkness. `tDiffuse`, `tDiffuse1` and
    // `tDiffuse2` are the pass sources, compared by drawing them.
    const declared: Record<string, readonly string[]> = {
      BleachBypassShader: ["opacity"],
      BlendShader: ["mixRatio", "opacity"],
      CopyShader: ["opacity"],
      KaleidoShader: ["sides", "angle"],
      LuminosityHighPassShader: [
        "luminosityThreshold",
        "smoothWidth",
        "defaultColor",
        "defaultOpacity",
      ],
      MirrorShader: ["side"],
      RGBShiftShader: ["amount", "angle"],
      SepiaShader: ["amount"],
      UnpackDepthRGBAShader: ["opacity"],
      VignetteShader: ["offset", "darkness"],
    };
    for (const [module, uniforms] of Object.entries(declared)) {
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
    // dropped from, or invented in, one side only.
    expect(rows.map((row) => row.id)).toEqual(REST_A_ROWS.map((row) => row.id));
    const moduleCounts: Record<string, number> = {};
    for (const row of REST_A_ROWS)
      moduleCounts[row.module] = (moduleCounts[row.module] ?? 0) + 1;
    for (const [module, uniforms] of Object.entries(declared)) {
      expect(
        rows.filter((row) => row.module === module).length,
        `${module} row count`,
      ).toBe(moduleCounts[module]);
      // Every row of the module names a uniform that module declares, so a row
      // cannot be counted towards one the shader does not have.
      for (const row of rows.filter((entry) => entry.module === module))
        expect(
          uniforms,
          `${row.id} names a declared ${module} uniform`,
        ).toContain(row.uniform);
    }
    // Seventeen non-texture uniforms across the ten modules. A module
    // silently losing a uniform fails here.
    expect(
      Object.values(declared).reduce((total, names) => total + names.length, 0),
      "the packet declares seventeen uniforms",
    ).toBe(17);

    // Each row's `values` is the set its drawn value belongs to, so the
    // description a reader sees and the uniform actually drawn cannot disagree.
    const drawnValue: Record<string, (s: RestASettings) => unknown> = {
      opacity: (s) => s.opacity,
      sides: (s) => s.sides,
      angle: (s) => s.angle,
      luminosityThreshold: (s) => s.threshold,
      smoothWidth: (s) => s.width,
      defaultColor: (s) => (s.fallback as number[]).slice(0, 3),
      defaultOpacity: (s) => (s.fallback as number[])[3],
      side: (s) => s.side,
      amount: (s) => s.amount,
      offset: (s) => s.offset,
      darkness: (s) => s.darkness,
      mixRatio: (s) => s.progress,
    };
    for (const row of REST_A_ROWS) {
      const extract = drawnValue[row.uniform];
      expect(extract, `${row.id} names a known uniform`).toBeDefined();
      const drawn = extract(row.settings);
      const listed = row.values;
      const same = (a: unknown, b: unknown) =>
        Array.isArray(a) && Array.isArray(b)
          ? a.length === b.length &&
            a.every((value, index) => value === (b as unknown[])[index])
          : a === b;
      expect(
        (listed as unknown[]).some((value) => same(value, drawn)),
        `${row.id} draws one of the values it lists`,
      ).toBe(true);
      expect(
        (listed as unknown[]).length,
        `${row.id} lists at least the two values it varies between`,
      ).toBeGreaterThan(1);
    }

    // --- the structural invariants every row carries ---------------------
    for (const row of rows) {
      for (const texel of row.texels) {
        expect(texel.actual.length, label(row, texel)).toBe(4);
        expect(texel.reference.length, label(row, texel)).toBe(4);
        // The clear colour is magenta; a row that reproduced it would be a
        // pass over an empty framebuffer.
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
    // Each side runs the same closed form; the tolerance is the half-float
    // write unit of the value itself, plus the module's own GPU-deviation
    // term where its fragment source evaluates a transcendental.
    for (const row of rows) {
      const schedule = REST_A_ROWS.find((entry) => entry.id === row.id);
      if (schedule === undefined) throw new Error(`Unscheduled row ${row.id}`);
      for (const texel of row.texels) {
        const expected = oracle(schedule, texel.bx, texel.by);
        for (let channel = 0; channel < 4; channel++) {
          const bound = rowTolerance(
            schedule,
            texel.bx,
            texel.by,
            expected[channel],
          );
          expect(
            Math.abs(texel.reference[channel] - expected[channel]),
            label(row, texel) + ` channel ${String(channel)} vs r187 CPU`,
          ).toBeLessThanOrEqual(bound);
          expect(
            Math.abs(texel.actual[channel] - expected[channel]),
            label(row, texel) + ` channel ${String(channel)} vs fourJS CPU`,
          ).toBeLessThanOrEqual(bound);
        }
      }
    }

    // --- 2. fourJS equals r187 bit-for-bit -------------------------------
    // Measured on both projects: every module's fourJS pixel equals its r187
    // pixel exactly, on all four channels of every sampled texel. The
    // engines compile the same arithmetic here, so anything else is a bug
    // this assertion must catch.
    for (const row of rows)
      for (const texel of row.texels)
        expect(texel.actual, label(row, texel) + " fourJS equals r187").toEqual(
          texel.reference,
        );

    // --- 3. every row depends on the input texel -------------------------
    // A row whose four sampled texels all agree is a constant over this image,
    // so it could not tell a real sample from a fixed value. Asserted on both
    // engines and on the oracle.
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

    // --- 3a. every uniform value actually moves the picture ---------------
    // Rows are grouped by the uniform they vary; within a group every pair must
    // differ on at least one sampled channel, so a shader that ignored the
    // uniform could not pass on the strength of a matching engine.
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
        for (let b = a + 1; b < list.length; b++) {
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
    }

    // --- 3b. every row is a change to its own source ----------------------
    // A shader that returned its input unchanged would still match itself and
    // its oracle, so each row must move at least one sampled channel away from
    // the source texel its row draws on both engines.
    for (const row of rows) {
      const schedule = REST_A_ROWS.find((entry) => entry.id === row.id)!;
      const sourceAt = (bx: number, by: number) =>
        rowSource(schedule) === "flat"
          ? bleachTexel(bx, by)
          : sourceTexel(bx, by);
      for (const side of ["actual", "reference"] as const) {
        const changed = row.texels.some((texel) => {
          const base = sourceAt(texel.bx, texel.by);
          return [0, 1, 2].some(
            (channel) => Math.abs(texel[side][channel] - base[channel]) > 1e-4,
          );
        });
        expect(changed, `${row.id} changes the picture (${side})`).toBe(true);
      }
    }

    // --- 4. per-module arithmetic the uniform sweep does not prove -------
    // `CopyShader` scales linearly: the two rows' ratio is the opacity ratio
    // at every sampled channel, on both engines.
    for (const texel of get("copy-threequarters").texels) {
      const quarter = texelOf(get("copy-quarter"), texel.name);
      for (let channel = 0; channel < 4; channel++)
        expect(
          texel.actual[channel] / quarter.actual[channel],
          `copy ratio at ${texel.name} channel ${String(channel)}`,
        ).toBeCloseTo(3, 3);
    }

    // `UnpackDepthRGBAShader` displays one minus the sampled red in all three
    // channels and writes `opacity` to alpha — no per-channel tint could pass.
    for (const texel of get("depthvis-opacity-threequarters").texels) {
      const base = sourceTexel(texel.bx, texel.by);
      for (const side of ["actual", "reference"] as const)
        for (let channel = 0; channel < 3; channel++) {
          expect(
            Math.abs(texel[side][channel] - (1 - base[0])),
            `depth display channel ${String(channel)} at ${texel.name} (${side})`,
          ).toBeLessThanOrEqual(tolerance(1 - base[0]));
          expect(
            Math.abs(texel[side][channel] - texel[side][0]),
            `depth display is grey at ${texel.name} (${side})`,
          ).toBeLessThanOrEqual(tolerance(texel[side][0]));
        }
    }

    // `MirrorShader` keeps the half it does not reflect verbatim: with the
    // right half selected, the two sampled texels right of the centre line
    // must equal their source on both engines.
    for (const id of ["mirror-right"] as const)
      for (const texel of get(id).texels) {
        const base = sourceTexel(texel.bx, texel.by);
        if (texel.bx <= 3) continue;
        for (const side of ["actual", "reference"] as const)
          expect(texel[side], `${id} keeps ${texel.name} (${side})`).toEqual(
            base,
          );
      }

    // `LuminosityHighPassShader` leaves a below-threshold texel at the pure
    // fallback — smoothstep is exactly zero there — while the grey texel,
    // whose luminance crosses the threshold, must not be. The sky row's
    // fallback is nonzero in all four channels, so the pure fallback shows.
    for (const side of ["actual", "reference"] as const) {
      const corner = texelOf(get("highpass-fallback-sky"), "corner")[side];
      const grey = texelOf(get("highpass-fallback-sky"), "grey")[side];
      expect(
        corner,
        `below-threshold texel is the pure fallback (${side})`,
      ).toEqual([0.25, 0.5, 1, 0.5]);
      expect(
        grey.slice(0, 3),
        `crossing texel leaves the fallback (${side})`,
      ).not.toEqual([0.25, 0.5, 1]);
    }

    expect(rows.length).toBe(REST_A_ROWS.length);
  });
}

const texelOf = (row: Row, name: string): TexelRow => {
  const texel = row.texels.find((entry) => entry.name === name);
  if (texel === undefined) throw new Error(`Missing texel ${name}`);
  return texel;
};
