import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import {
  BLUR_WEIGHTS,
  blurExpected,
  channelUnit,
  columnFlatTexel,
  convolutionExpected,
  KERNEL_DELTA,
  KERNEL_RAMP,
  rowFlatTexel,
  sampleImageNearestAt,
  sourceTexel,
  tiltShiftExpected,
  texelUv,
  WIDTH,
} from "./addon-blur-expected.mjs";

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
  readonly texels: TexelRow[];
}

/**
 * Per-channel tolerance: one half-float unit of the value's own magnitude plus
 * one, which is where the `rgba16float` write quantises, plus a small budget
 * for the float32 rounding the weights and the accumulation order introduce.
 * It is not a fraction of a row's peak, so a small correct value and a large
 * correct value are held to the same relative standard.
 */
function tolerance(value: number): number {
  return channelUnit(value) * (1 + Math.abs(value));
}

const label = (row: Row, texel: TexelRow) =>
  `${row.id} (${row.module}.${row.uniform}) texel ${texel.name} ${String(texel.bx)},${String(texel.by)}`;

/**
 * The r187 blur-family add-on comparison: five modules, every non-texture
 * uniform, at two values per uniform, on whichever Playwright project loads
 * the page.
 *
 * Three things are asserted for every row and every sampled channel:
 *
 * 1. the CPU oracle in `addon-blur-expected.mjs` (which imports no renderer)
 *    predicts the r187 pixel;
 * 2. fourJS and r187 are equal to each other;
 * 3. the row is not the clear colour, so a row cannot pass by drawing nothing.
 */
export function registerAddonBlurTest(): void {
  test("blur, tilt shift and convolution match r187 per uniform on WebGL2 and WebGPU", async ({
    page,
  }, info) => {
    await loadProbe(page, "addon-blur-page.mjs", "[data-addon-blur=ready]");
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            addonBlurProbe(gpu: boolean): Promise<Row[]>;
          }
        ).addonBlurProbe(gpu),
      info.project.name === "webgpu",
    );
    const byId = new Map(rows.map((row) => [row.id, row]));
    const get = (id: string): Row => {
      const row = byId.get(id);
      if (row === undefined) throw new Error(`Missing row ${id}`);
      return row;
    };

    // Every module in this packet, and every non-texture uniform it declares.
    const declared: Record<string, string[]> = {
      HorizontalBlurShader: ["h"],
      VerticalBlurShader: ["v"],
      HorizontalTiltShiftShader: ["h", "r"],
      VerticalTiltShiftShader: ["v", "r"],
      ConvolutionShader: ["cKernel", "uImageIncrement"],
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

    // CHALLENGER: pin each module's row count, so a dropped row cannot
    // silently shrink one module's comparison while the 25 total still holds.
    const moduleCounts: Record<string, number> = {
      HorizontalBlurShader: 5,
      VerticalBlurShader: 5,
      HorizontalTiltShiftShader: 5,
      VerticalTiltShiftShader: 5,
      ConvolutionShader: 5,
    };
    for (const [module, count] of Object.entries(moduleCounts))
      expect(
        rows.filter((row) => row.module === module).length,
        `${module} row count`,
      ).toBe(count);

    // --- the structural invariant every row carries ---------------------
    for (const row of rows) {
      for (const texel of row.texels) {
        expect(texel.actual.length, label(row, texel)).toBe(4);
        expect(texel.reference.length, label(row, texel)).toBe(4);
        // The clear colour is magenta; a row that reproduced it would be a
        // pass over an empty framebuffer.
        expect(
          texel.actual.slice(0, 3),
          label(row, texel) + " off the clear colour",
        ).not.toEqual([1, 0, 1]);
        expect(
          texel.reference.slice(0, 3),
          label(row, texel) + " reference off the clear colour",
        ).not.toEqual([1, 0, 1]);
      }
    }

    // Every row is one uniform value set drawn twice: once by fourJS and once
    // by r187. Both are float targets read back in the same order, and every
    // tap coordinate in this fixture is dyadic, so the two agree on every
    // channel of every sampled texel up to float32 rounding of the tap sum —
    // fourJS's tilt-shift pairs symmetric taps while r187 sums them in tap
    // order, so the comparison is held to the half-float tolerance rather
    // than to bit equality.
    for (const row of rows)
      for (const texel of row.texels)
        for (let channel = 0; channel < 4; channel++)
          expect(
            Math.abs(texel.actual[channel] - texel.reference[channel]),
            label(row, texel) + ` channel ${String(channel)} fourJS vs r187`,
          ).toBeLessThanOrEqual(
            tolerance(
              Math.max(texel.actual[channel], texel.reference[channel]),
            ),
          );

    // --- 1. HorizontalBlurShader and VerticalBlurShader -----------------
    // The oracle only ever moves the sample coordinate along the shader's own
    // axis, so a shader that leaked blur onto the other axis cannot match it.
    for (const [id, axis, step] of [
      ["hblur-h-eighth", "horizontal", 1 / 8],
      ["hblur-h-quarter", "horizontal", 1 / 4],
      ["vblur-v-eighth", "vertical", 1 / 8],
      ["vblur-v-quarter", "vertical", 1 / 4],
      ["hblur-h-nondyadic", "horizontal", 0.2],
      ["vblur-v-nondyadic", "vertical", 0.2],
    ] as const)
      for (const texel of get(id).texels) {
        const expected = blurExpected({
          uv: texelUv(texel.bx, texel.by),
          axis,
          step,
        });
        for (let channel = 0; channel < 4; channel++) {
          expect(
            Math.abs(texel.reference[channel] - expected[channel]),
            label(get(id), texel) + ` channel ${String(channel)} vs CPU`,
          ).toBeLessThanOrEqual(tolerance(expected[channel]));
        }
      }
    // The two step values produce different pixels: on this source the
    // one-texel and two-texel taps weight different columns and rows.
    for (const [a, b] of [
      ["hblur-h-eighth", "hblur-h-quarter"],
      ["vblur-v-eighth", "vblur-v-quarter"],
      ["hblur-h-eighth", "hblur-h-nondyadic"],
      ["vblur-v-eighth", "vblur-v-nondyadic"],
    ] as const)
      expect(
        get(a).texels.map((texel) => texel.actual),
        `${a} and ${b} differ`,
      ).not.toEqual(get(b).texels.map((texel) => texel.actual));

    // CHALLENGER: the non-dyadic rows must depend on the sampler *interpolating*
    // and not on it snapping to the nearest texel. On the horizontal axis the
    // dyadic steps are whole texels, where linear and nearest sampling agree;
    // 0.2 taps fall between centres on both axes. Each texel's r187 reference
    // must therefore sit within the row tolerance of the linear prediction and
    // far outside it from the nearest one — so the oracle comparison above
    // really exercises bilinear filtering instead of passing under either
    // filter. The nearest distance is asserted per texel on the channel where
    // the two filters disagree most, because one channel (alpha here) can
    // coincide.
    for (const [id, axis] of [
      ["hblur-h-nondyadic", "horizontal"],
      ["vblur-v-nondyadic", "vertical"],
    ] as const) {
      let worstLinear = 0,
        nearestGap = Infinity;
      for (const texel of get(id).texels) {
        const uv = texelUv(texel.bx, texel.by);
        const linear = blurExpected({ uv, axis, step: 0.2 });
        const nearest = blurExpected({
          uv,
          axis,
          step: 0.2,
          sampler: sampleImageNearestAt,
        });
        let texelGap = 0,
          texelLinear = 0;
        for (let channel = 0; channel < 4; channel++) {
          texelGap = Math.max(
            texelGap,
            Math.abs(linear[channel] - nearest[channel]) /
              tolerance(linear[channel]),
          );
          texelLinear = Math.max(
            texelLinear,
            Math.abs(texel.reference[channel] - linear[channel]) /
              tolerance(linear[channel]),
          );
        }
        worstLinear = Math.max(worstLinear, texelLinear);
        nearestGap = Math.min(nearestGap, texelGap);
      }
      // r187 is the linear filter, so its pixels are the linear prediction...
      expect(
        worstLinear,
        `${id} r187 matches bilinear sampling`,
      ).toBeLessThanOrEqual(1);
      // ...and switching to nearest would miss by at least one tolerance unit
      // on every sampled texel, which is what makes this row filter-sensitive.
      expect(
        nearestGap,
        `${id} distinguishes bilinear from nearest sampling`,
      ).toBeGreaterThan(1);
    }

    // CHALLENGER: the axis-only rows. The row-flat image is constant along x,
    // so a horizontal-only blur returns it exactly at both step values on
    // both engines; a vertical blur would mix rows of different values.
    for (const [id, at] of [
      ["hblur-rowflat-eighth", rowFlatTexel],
      ["hblur-rowflat-quarter", rowFlatTexel],
      ["vblur-columnflat-eighth", columnFlatTexel],
      ["vblur-columnflat-quarter", columnFlatTexel],
    ] as const)
      for (const texel of get(id).texels) {
        const unchanged = at(texel.bx, texel.by);
        expect(
          texel.actual.slice(0, 3),
          `${id} leaves the flat image unchanged on fourJS`,
        ).toEqual([...unchanged].slice(0, 3));
        expect(
          texel.reference.slice(0, 3),
          `${id} leaves the flat image unchanged on r187`,
        ).toEqual([...unchanged].slice(0, 3));
      }

    // --- 2. HorizontalTiltShiftShader and VerticalTiltShiftShader -------
    // The spacing is `step * abs(r - uv.y)`; the oracle reproduces it per
    // texel, so both the focus band `r` and the blur amount `h`/`v` are pinned
    // per row rather than assumed.
    for (const [id, axis, step, r] of [
      ["tilth-r-quarter", "horizontal", 1 / 8, 0.25],
      ["tilth-r-threequarters", "horizontal", 1 / 8, 0.75],
      ["tilth-h-eighth", "horizontal", 1 / 8, 0.5],
      ["tilth-h-quarter", "horizontal", 1 / 4, 0.5],
      ["tiltv-r-quarter", "vertical", 1 / 8, 0.25],
      ["tiltv-r-threequarters", "vertical", 1 / 8, 0.75],
      ["tiltv-v-eighth", "vertical", 1 / 8, 0.5],
      ["tiltv-v-quarter", "vertical", 1 / 4, 0.5],
      ["tilth-focus-exact", "horizontal", 1 / 8, 0.375],
      ["tiltv-focus-exact", "vertical", 1 / 8, 0.375],
    ] as const)
      for (const texel of get(id).texels) {
        const uv = texelUv(texel.bx, texel.by);
        const expected = tiltShiftExpected({ uv, axis, step, r });
        for (let channel = 0; channel < 4; channel++)
          expect(
            Math.abs(texel.reference[channel] - expected[channel]),
            label(get(id), texel) + ` channel ${String(channel)} vs CPU`,
          ).toBeLessThanOrEqual(tolerance(expected[channel]));
      }
    // Both values of each pair move the picture, so neither row is the
    // default: `r` rewrites the per-row blur profile and `h`/`v` scales it.
    for (const [a, b] of [
      ["tilth-r-quarter", "tilth-r-threequarters"],
      ["tilth-h-eighth", "tilth-h-quarter"],
      ["tiltv-r-quarter", "tiltv-r-threequarters"],
      ["tiltv-v-eighth", "tiltv-v-quarter"],
    ] as const)
      expect(
        get(a).texels.map((texel) => texel.actual),
        `${a} and ${b} differ`,
      ).not.toEqual(get(b).texels.map((texel) => texel.actual));
    // The focus band is real, not just a second blur amount: at the row the
    // r value focuses (uv.y = 0.125 against r = 0.25) the tap spread is
    // `4 * step * abs(r - uv.y)` = 1/16 of the image, an eighth of the plain
    // blur's spread, so the tilt row at the focused texel must differ from
    // the plain blur row at the same step — on both engines.
    for (const [tiltId, blurId, focusedBy] of [
      ["tilth-r-quarter", "hblur-h-eighth", 0],
      ["tiltv-r-quarter", "vblur-v-eighth", 0],
    ] as const) {
      const uv = texelUv(3, focusedBy);
      expect(
        4 * (1 / 8) * Math.abs(0.25 - uv[1]),
        `the ${String(tiltId)} focus band is tighter than the plain blur`,
      ).toBeLessThan(4 * (1 / 8));
      for (const side of ["actual", "reference"] as const)
        expect(
          get(tiltId).texels.find((texel) => texel.by === focusedBy)![side],
          `${String(tiltId)} modulates the blur at the focused row (${side})`,
        ).not.toEqual(
          get(blurId).texels.find((texel) => texel.by === focusedBy)![side],
        );
    }

    // CHALLENGER: the focus band's *minimum*. `r = 0.375` is exactly the uv.y
    // of row 1, so `abs(r - uv.y)` is exactly zero there and the nine taps
    // coincide on the centre texel: that row of both tilt shaders must
    // reproduce the source, on both engines. Every other tilt row only shows
    // the falloff changing something, which a falloff with a wrong offset or a
    // floor — a spacing clamped away from zero, so the effect never fully
    // focuses — would still satisfy. These rows are the only place the exact
    // zero is observable.
    for (const id of ["tilth-focus-exact", "tiltv-focus-exact"] as const) {
      const focused = get(id).texels.filter((texel) => texel.by === 1);
      expect(focused.length, `${id} samples row 1`).toBeGreaterThan(0);
      for (const texel of focused) {
        const source = sourceTexel(texel.bx, texel.by);
        for (const side of ["actual", "reference"] as const)
          for (let channel = 0; channel < 4; channel++)
            expect(
              Math.abs(texel[side][channel] - source[channel]),
              `${id} texel ${texel.name} ${side} channel ${String(channel)} at the exact focus row`,
            ).toBeLessThanOrEqual(tolerance(source[channel]));
      }
      // The sampled rows outside the band must still move, so the row is not
      // sharp everywhere and passing by ignoring `r` altogether.
      for (const texel of get(id).texels.filter((t) => t.by !== 1))
        expect(
          Math.abs(texel.actual[0] - sourceTexel(texel.bx, texel.by)[0]),
          `${id} texel ${texel.name} is blurred away from the focus row`,
        ).toBeGreaterThan(tolerance(texel.actual[0]) * 8);
    }

    // --- 3. ConvolutionShader -------------------------------------------
    // Both kernels and all three increments, per texel against the oracle.
    for (const [id, kernel, increment] of [
      ["conv-kernel-ramp", KERNEL_RAMP, [1 / 8, 0]],
      ["conv-kernel-delta", KERNEL_DELTA, [1 / 8, 0]],
      ["conv-increment-left", KERNEL_RAMP, [-1 / 8, 0]],
      ["conv-increment-up", KERNEL_RAMP, [0, 1 / 8]],
      ["conv-delta-halfstep", KERNEL_DELTA, [1 / 16, 0]],
    ] as const)
      for (const texel of get(id).texels) {
        const expected = convolutionExpected({
          uv: texelUv(texel.bx, texel.by),
          kernel,
          increment,
        });
        for (let channel = 0; channel < 4; channel++)
          expect(
            Math.abs(texel.reference[channel] - expected[channel]),
            label(get(id), texel) + ` channel ${String(channel)} vs CPU`,
          ).toBeLessThanOrEqual(tolerance(expected[channel]));
      }
    // The delta kernel's output is exactly the texel six steps up-increment
    // from the sampled one: one tap of weight 1, all coordinates dyadic, so
    // no averaging and no rounding can hide it on either engine.
    //
    // CHALLENGER: this row alone is weak evidence. At 1/8 the six-tap shift
    // pushes every one of the four sampled texels past column 0, so the clamp
    // satisfies the assertion and a wrong shift width would still match. The
    // 1/16 row below lands three of the four samples on *interior* columns, so
    // the shift is pinned where a sign or half-width error is observable; both
    // rows are checked, and at least one interior landing is required.
    let interiorLandings = 0;
    for (const [id, taps] of [
      ["conv-kernel-delta", 6],
      ["conv-delta-halfstep", 3],
    ] as const)
      for (const texel of get(id).texels) {
        const unclamped = texel.bx - taps;
        if (unclamped >= 0 && unclamped <= WIDTH - 1) interiorLandings++;
        const shifted = sourceTexel(
          Math.min(WIDTH - 1, Math.max(0, unclamped)),
          texel.by,
        );
        expect(
          texel.actual,
          label(get(id), texel) + " is the shifted texel",
        ).toEqual([...shifted]);
        expect(
          texel.reference,
          label(get(id), texel) + " reference is the shifted texel",
        ).toEqual([...shifted]);
      }
    // Without an interior landing the whole "exactly one shifted texel" claim
    // would be a statement about the clamp, not about the convolution.
    expect(
      interiorLandings,
      "delta rows land on interior texels",
    ).toBeGreaterThan(0);
    // Kernel contents and increment direction both matter.
    for (const [a, b] of [
      ["conv-kernel-ramp", "conv-kernel-delta"],
      ["conv-kernel-ramp", "conv-increment-left"],
      ["conv-kernel-ramp", "conv-increment-up"],
      ["conv-delta-halfstep", "conv-kernel-delta"],
    ] as const)
      expect(
        get(a).texels.map((texel) => texel.actual),
        `${a} and ${b} differ`,
      ).not.toEqual(get(b).texels.map((texel) => texel.actual));

    // The weights really are r187's nine Gaussian taps: the ramp kernel is a
    // different length (25), so a nine-tap-only implementation cannot serve
    // both families with one hard-coded weight table.
    expect(BLUR_WEIGHTS.length).toBe(9);
    expect(KERNEL_RAMP.length).toBe(25);
    expect(KERNEL_DELTA.filter((weight) => weight !== 0).length).toBe(1);

    expect(rows.length).toBe(25);
  });
}
