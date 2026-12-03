import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import {
  brightnessContrastExpected,
  channelUnit,
  CLEAR,
  COLOR_ROWS,
  colorCorrectionExpected,
  colorifyExpected,
  exposureExpected,
  hueSaturationExpected,
  hueSaturationTolerance,
  R187_HUE_PI,
  TRIG_DEVIATION,
  sourceTexel,
  TEXELS,
  texelUv,
} from "./addon-color-expected.mjs";
import type { ColorRow } from "./addon-color-expected.mjs";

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
function oracle(row: ColorRow, bx: number, by: number, pi: number): number[] {
  const base = sourceTexel(bx, by);
  const s = row.settings;
  switch (row.module) {
    case "BrightnessContrastShader":
      return brightnessContrastExpected({
        base,
        brightness: s.brightness ?? 0,
        contrast: s.contrast ?? 0,
      });
    case "HueSaturationShader":
      return hueSaturationExpected({
        base,
        hue: s.hue ?? 0,
        saturation: s.saturation ?? 0,
        pi,
      });
    case "ColorCorrectionShader":
      return colorCorrectionExpected({
        base,
        power: s.power ?? [2, 2, 2],
        multiply: s.multiply ?? [1, 1, 1],
        add: s.add ?? [0, 0, 0],
      });
    case "ColorifyShader":
      return colorifyExpected(base, s.color ?? [1, 1, 1]);
    case "ExposureShader":
      return exposureExpected(base, s.exposure ?? 1);
  }
}

/**
 * The r187 colour-family add-on comparison: five modules, every uniform at two
 * or three values, on whichever Playwright project loads the page.
 *
 * Three things are asserted for every row and every sampled channel:
 *
 * 1. the CPU oracle in `addon-color-expected.mjs` (which imports no renderer)
 *    predicts each engine's pixel, using that engine's own arithmetic for
 *    `HueSaturationShader`;
 * 2. fourJS and r187 are equal to each other — bit-for-bit on four of the five
 *    modules, and within the measured GPU trig bound on the hue rows;
 * 3. the value is inside the half-float tolerance, and the row is not the clear
 *    colour, so a row cannot pass by drawing nothing.
 */
export function registerAddonColorTest(): void {
  test("brightness, hue, correction, colorify and exposure match r187 per uniform on WebGL2 and WebGPU", async ({
    page,
  }, info) => {
    await loadProbe(page, "addon-color-page.mjs", "[data-addon-color=ready]");
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            addonColorProbe(gpu: boolean): Promise<Row[]>;
          }
        ).addonColorProbe(gpu),
      info.project.name === "webgpu",
    );
    const byId = new Map(rows.map((row) => [row.id, row]));
    const get = (id: string): Row => {
      const row = byId.get(id);
      if (row === undefined) throw new Error(`Missing row ${id}`);
      return row;
    };
    const texelOf = (id: string, name: string): TexelRow => {
      const texel = get(id).texels.find((entry) => entry.name === name);
      if (texel === undefined) throw new Error(`Missing texel ${id}/${name}`);
      return texel;
    };

    // Every module in this packet, and every uniform it declares. Read off the
    // r187 shader sources: BrightnessContrastShader takes brightness and
    // contrast, HueSaturationShader hue and saturation, ColorCorrectionShader
    // powRGB/mulRGB/addRGB, ColorifyShader color and ExposureShader exposure.
    // `tDiffuse` is the pass's source, compared by drawing it at all.
    const declared: Record<string, readonly string[]> = {
      BrightnessContrastShader: ["brightness", "contrast"],
      HueSaturationShader: ["hue", "saturation"],
      ColorCorrectionShader: ["powRGB", "mulRGB", "addRGB"],
      ColorifyShader: ["color"],
      ExposureShader: ["exposure"],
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
    expect(rows.map((row) => row.id)).toEqual(COLOR_ROWS.map((row) => row.id));
    const moduleCounts: Record<string, number> = {};
    for (const row of COLOR_ROWS)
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
    // Nine non-texture uniforms across the five modules: two + two + three +
    // one + one. A module silently losing a uniform fails here.
    expect(
      Object.values(declared).reduce((total, names) => total + names.length, 0),
      "the packet declares nine uniforms",
    ).toBe(9);

    // Each row's `values` is the set its `settings` value belongs to, so the
    // description a reader sees and the uniform actually drawn cannot disagree.
    const settingKey: Record<string, string> = {
      brightness: "brightness",
      contrast: "contrast",
      hue: "hue",
      saturation: "saturation",
      powRGB: "power",
      mulRGB: "multiply",
      addRGB: "add",
      color: "color",
      exposure: "exposure",
    };
    for (const row of COLOR_ROWS) {
      const key = settingKey[row.uniform];
      expect(key, `${row.id} names a known settings key`).toBeDefined();
      const drawn = row.settings[key as keyof typeof row.settings];
      const listed = row.values as readonly unknown[];
      const same = (a: unknown, b: unknown) =>
        Array.isArray(a) && Array.isArray(b)
          ? a.length === b.length &&
            a.every((value, index) => value === (b as unknown[])[index])
          : a === b;
      expect(
        listed.some((value) => same(value, drawn)),
        `${row.id} draws one of the values it lists`,
      ).toBe(true);
      expect(
        listed.length,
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

    // Every row is one uniform value set drawn twice: once by fourJS and once
    // by r187. Both are float targets read back in the same order, so the two
    // must agree on every channel of every sampled texel.
    //
    // Four of the five modules are bit-identical. `HueSaturationShader` is the
    // one module whose two engines do not compute the same thing: fourJS bakes
    // the rotation weights on the CPU in double precision, r187 calls
    // `sin`/`cos` on the GPU and bakes the literal `3.14159265` for pi. That
    // GPU trig error is measured ({@link TRIG_DEVIATION}, 2^-11, above the
    // 3.75e-4 worst case seen over these rows' arguments) and
    // {@link hueSaturationTolerance} amplifies it exactly as the shader does;
    // everything else is compared bit-for-bit.
    const hueRows = rows.filter((row) => row.module === "HueSaturationShader");
    const exactRows = rows.filter(
      (row) => row.module !== "HueSaturationShader",
    );
    for (const row of exactRows)
      for (const texel of row.texels)
        expect(texel.actual, label(row, texel) + " fourJS equals r187").toEqual(
          texel.reference,
        );
    for (const row of hueRows) {
      const schedule = COLOR_ROWS.find((entry) => entry.id === row.id);
      if (schedule === undefined) throw new Error(`Unscheduled row ${row.id}`);
      for (const texel of row.texels) {
        const base = sourceTexel(texel.bx, texel.by);
        for (let channel = 0; channel < 4; channel++)
          expect(
            Math.abs(texel.actual[channel] - texel.reference[channel]),
            label(row, texel) + ` channel ${String(channel)} fourJS vs r187`,
          ).toBeLessThanOrEqual(
            hueSaturationTolerance({
              base,
              saturation: schedule.settings.saturation ?? 0,
              value: texel.reference[channel],
            }),
          );
      }
    }

    // --- 1. every row against the renderer-free oracle -------------------
    // Each side is predicted with its own arithmetic: `R187_HUE_PI` and the
    // measured GPU trig term for the r187 read, `Math.PI` and no trig term for
    // fourJS's (which bakes the weights on the CPU).
    for (const row of rows) {
      const schedule = COLOR_ROWS.find((entry) => entry.id === row.id);
      if (schedule === undefined) throw new Error(`Unscheduled row ${row.id}`);
      const hue = row.module === "HueSaturationShader";
      for (const texel of row.texels) {
        const base = sourceTexel(texel.bx, texel.by);
        const reference = oracle(schedule, texel.bx, texel.by, R187_HUE_PI);
        const actual = oracle(schedule, texel.bx, texel.by, Math.PI);
        for (let channel = 0; channel < 4; channel++) {
          const saturation = schedule.settings.saturation ?? 0;
          const bound = (value: number, trigError: number) =>
            hue
              ? hueSaturationTolerance({
                  base,
                  saturation,
                  value,
                  trigError,
                })
              : tolerance(value);
          expect(
            Math.abs(texel.reference[channel] - reference[channel]),
            label(row, texel) + ` channel ${String(channel)} vs r187 CPU`,
          ).toBeLessThanOrEqual(bound(reference[channel], TRIG_DEVIATION));
          expect(
            Math.abs(texel.actual[channel] - actual[channel]),
            label(row, texel) + ` channel ${String(channel)} vs fourJS CPU`,
          ).toBeLessThanOrEqual(bound(actual[channel], 0));
        }
      }
    }

    // --- 2. every row depends on the input texel -------------------------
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

    // --- 3. every uniform value actually moves the picture ---------------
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

    // --- 3a. every row is a change to the source --------------------------
    // A shader that returned its input unchanged would still match itself and
    // its oracle, so each row must move at least one sampled channel away from
    // the source texel on both engines. This is what rules out a fixture whose
    // effect silently did nothing.
    for (const row of rows) {
      for (const side of ["actual", "reference"] as const) {
        const changed = row.texels.some((texel) => {
          const base = sourceTexel(texel.bx, texel.by);
          return [0, 1, 2].some(
            (channel) => Math.abs(texel[side][channel] - base[channel]) > 1e-4,
          );
        });
        expect(changed, `${row.id} changes the picture (${side})`).toBe(true);
      }
    }

    // --- 3b. alpha is the source's, on every module -----------------------
    // All five fragment sources pass `texel.w` through untouched, so any row
    // whose alpha moved is reading or writing the wrong texel.
    for (const row of rows)
      for (const texel of row.texels) {
        const alpha = sourceTexel(texel.bx, texel.by)[3];
        expect(texel.actual[3], label(row, texel) + " fourJS alpha").toBe(
          alpha,
        );
        expect(texel.reference[3], label(row, texel) + " r187 alpha").toBe(
          alpha,
        );
      }

    // --- 4. per-module arithmetic the uniform sweep does not prove -------
    // `BrightnessContrastShader`'s two contrast branches meet at zero: the
    // negative row multiplies the offset from the 0.5 pivot by `1 + contrast`
    // and the positive one divides by `1 - contrast`. So a texel away from the
    // pivot must move *closer* to it at `contrast = -0.5` and *further* at
    // `contrast = 0.75`, on both engines.
    const midpointRatio = (
      id: string,
      name: string,
      side: "actual" | "reference",
    ) => {
      const texel = texelOf(id, name);
      const base = sourceTexel(texel.bx, texel.by);
      const value = base[0] + 0.125;
      return (texel[side][0] - 0.5) / (value - 0.5);
    };
    for (const side of ["actual", "reference"] as const) {
      expect(
        midpointRatio("bc-contrast-lower", "saturated", side),
        `negative contrast scales toward the pivot (${side})`,
      ).toBeCloseTo(0.5, 6);
      expect(
        midpointRatio("bc-contrast-higher", "saturated", side),
        `positive contrast scales away from the pivot (${side})`,
      ).toBeCloseTo(4, 6);
    }

    // `HueSaturationShader` leaves a grey input neutral: the rotation's rows
    // each sum to one, so a channel-equal input stays channel-equal.
    for (const id of ["hs-hue-zero", "hs-hue-quarter", "hs-hue-half"]) {
      for (const side of ["actual", "reference"] as const) {
        const texel = texelOf(id, "grey")[side];
        for (const [a, b] of [
          [0, 1],
          [1, 2],
        ] as const)
          expect(
            Math.abs(texel[a] - texel[b]),
            `${id} keeps the grey input neutral (${side})`,
          ).toBeLessThanOrEqual(tolerance(texel[a]));
      }
    }
    // Hue is a rotation: at a saturated texel the channel *sum* is preserved
    // to rounding, which a per-channel tweak of the input would not be.
    for (const id of ["hs-hue-zero", "hs-hue-quarter", "hs-hue-half"]) {
      const texel = texelOf(id, "saturated");
      const base = sourceTexel(texel.bx, texel.by);
      const sum = (values: number[]) => values[0] + values[1] + values[2];
      const rotatedSum = hueSaturationExpected({
        base,
        hue: 0,
        saturation: 0,
      });
      expect(
        sum(rotatedSum.slice(0, 3)),
        `${id} rotation preserves the channel sum`,
      ).toBeCloseTo(sum(base.slice(0, 3)), 6);
      expect(
        Math.abs(sum(texel.actual.slice(0, 3)) - sum(base.slice(0, 3))),
        `${id} preserves the channel sum on fourJS`,
      ).toBeLessThanOrEqual(tolerance(base[0]) * 3);
    }

    // `ColorifyShader` is a luminance tint: every sampled texel's three output
    // channels sit in the ratio of the tint, which no per-channel scale of the
    // source reproduces.
    for (const [id, tint] of [
      ["colorify-white", [1, 1, 1]],
      ["colorify-midnight", [0.5, 0.75, 1]],
      ["colorify-ember", [1, 0.5, 0.25]],
    ] as const) {
      for (const texel of get(id).texels) {
        const rgb = texel.actual.slice(0, 3);
        const scaled = rgb.map((value) => value / tint[0]);
        for (let channel = 1; channel < 3; channel++)
          expect(
            Math.abs(rgb[channel] - scaled[0] * tint[channel]),
            `${id} tints by the ratio of ${texel.name}`,
          ).toBeLessThanOrEqual(tolerance(rgb[channel]));
        // Alpha is the source's, never the tint's.
        expect(
          texel.actual[3],
          `${id} keeps the source alpha at ${texel.name}`,
        ).toBe(sourceTexel(texel.bx, texel.by)[3]);
      }
    }

    // `ExposureShader` scales, so the two rows' ratio is the exposure ratio at
    // every sampled channel, and the doubled row is strictly brighter.
    for (const texel of get("exposure-double").texels) {
      const half = texelOf("exposure-half", texel.name).actual;
      for (let channel = 0; channel < 3; channel++) {
        expect(
          texel.actual[channel],
          `exposure doubles ${texel.name} channel ${String(channel)}`,
        ).toBeGreaterThan(half[channel]);
        expect(
          texel.actual[channel] / half[channel],
          `exposure ratio at ${texel.name} channel ${String(channel)}`,
        ).toBeCloseTo(4, 3);
      }
    }

    // `ColorCorrectionShader`'s exponent is applied per channel: at a texel
    // whose channels differ, the mixed-exponent row must not equal the
    // uniform-square row, which a scalar exponent would produce.
    for (const texel of get("cc-pow-mixed").texels) {
      if (texel.name === "grey") continue;
      expect(
        texel.actual.slice(0, 3),
        `the per-channel exponent changes ${texel.name}`,
      ).not.toEqual(texelOf("cc-pow-square", texel.name).actual.slice(0, 3));
    }

    // The fixture samples texel centres, so the uv each row reads is the one
    // the oracle assumes. A fixture that shifted the quad by half a texel would
    // still match r187 and would still fail the oracle.
    for (const [name, bx, by] of TEXELS) {
      const [u, v] = texelUv(bx, by);
      expect(u * 8 - 0.5, `${name} u is a texel centre`).toBe(bx);
      expect(v * 4 - 0.5, `${name} v is a texel centre`).toBe(by);
    }

    expect(rows.length).toBe(COLOR_ROWS.length);
  });
}
