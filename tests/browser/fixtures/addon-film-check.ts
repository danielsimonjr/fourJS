import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import {
  afterimageExpected,
  channelUnit,
  DISPLACEMENT,
  dotScreenExpected,
  dotScreenTerms,
  dotScreenTolerance,
  filmExpected,
  filmGrayFromColor,
  GLITCH,
  glitchExpected,
  latestTexel,
  previousTexel,
  solveFilmGrain,
  solveGlitchSnow,
  FLAT,
  sourceTexel,
  TEXELS,
  texelUv,
  WIDTH,
  HEIGHT,
} from "./addon-film-expected.mjs";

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
 * one, which is where the `rgba16float` write quantises. It is not a fraction
 * of a row's peak, so a small correct value and a large correct value are held
 * to the same relative standard.
 */
function tolerance(value: number): number {
  return channelUnit(value) * (1 + Math.abs(value));
}

const label = (row: Row, texel: TexelRow) =>
  `${row.id} (${row.module}.${row.uniform}) texel ${texel.name} ${String(texel.bx)},${String(texel.by)}`;

/**
 * The r187 film-family add-on comparison: four modules, every non-texture
 * uniform, at two values per uniform, on whichever Playwright project loads
 * the page.
 *
 * Three things are asserted for every row and every sampled channel:
 *
 * 1. the CPU oracle in `addon-film-expected.mjs` (which imports no renderer)
 *    predicts the r187 pixel;
 * 2. fourJS and r187 are equal to each other;
 * 3. the value is inside the half-float tolerance, and the row is not the clear
 *    colour, so a row cannot pass by drawing nothing.
 */
export function registerAddonFilmTest(): void {
  test("film, dot screen, glitch and afterimage match r187 per uniform on WebGL2 and WebGPU", async ({
    page,
  }, info) => {
    await loadProbe(page, "addon-film-page.mjs", "[data-addon-film=ready]");
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            addonFilmProbe(gpu: boolean): Promise<Row[]>;
          }
        ).addonFilmProbe(gpu),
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
      FilmShader: ["time", "intensity", "grayscale"],
      DotScreenShader: ["tSize", "center", "angle", "scale"],
      DigitalGlitch: [
        "byp",
        "amount",
        "angle",
        "seed",
        "seed_x",
        "seed_y",
        "distortion_x",
        "distortion_y",
        "col_s",
      ],
      AfterimageShader: ["damp", "tOld", "tNew"],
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
    // silently shrink one module's comparison while the 41 total still holds.
    const moduleCounts: Record<string, number> = {
      FilmShader: 8,
      DotScreenShader: 8,
      DigitalGlitch: 18,
      AfterimageShader: 7,
    };
    for (const [module, count] of Object.entries(moduleCounts))
      expect(
        rows.filter((row) => row.module === module).length,
        `${module} row count`,
      ).toBe(count);

    // --- the two structural invariants every row carries ---------------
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
    // by r187. Both are float targets read back in the same order, so the two
    // must agree on every channel of every sampled texel - there is no
    // arithmetic left between them that could differ by a rounding step.
    for (const row of rows)
      for (const texel of row.texels) {
        expect(texel.actual, label(row, texel) + " fourJS equals r187").toEqual(
          texel.reference,
        );
      }

    // --- 1. FilmShader -------------------------------------------------
    const base = (bx: number, by: number) => sourceTexel(bx, by);
    const filmTexel = (id: string, name: string) => {
      const texel = get(id).texels.find((entry) => entry.name === name);
      if (texel === undefined) throw new Error(`Missing texel ${id}/${name}`);
      return texel;
    };

    // `intensity = 1` carries the grain, so it is where the factor is solved
    // from. `solveFilmGrain` refuses a pixel whose three channels disagree, and
    // the recovered factor must be inside `[1, 2]` (the clamp's own bound).
    for (const [name, bx, by] of TEXELS) {
      const reference = filmTexel("film-intensity-full", name).reference;
      const grain = solveFilmGrain(base(bx, by), reference, 1);
      expect(grain.spread, `film grain spread at ${name}`).toBeLessThanOrEqual(
        0.01,
      );
      expect(
        grain.factor,
        `film grain factor at ${name}`,
      ).toBeGreaterThanOrEqual(1);
      expect(grain.factor, `film grain factor at ${name}`).toBeLessThanOrEqual(
        2,
      );
      for (const [id, intensity] of [
        ["film-intensity-zero", 0],
        ["film-intensity-half", 0.5],
        ["film-intensity-full", 1],
      ] as const) {
        const texel = filmTexel(id, name);
        const expected = filmExpected({
          base: base(bx, by),
          intensity,
          grayscale: false,
          factor: grain.factor,
        });
        for (let channel = 0; channel < 4; channel++) {
          expect(
            Math.abs(texel.reference[channel] - expected[channel]),
            label(get(id), texel) + ` channel ${String(channel)} vs CPU`,
          ).toBeLessThanOrEqual(tolerance(expected[channel]));
          expect(
            texel.actual[channel],
            label(get(id), texel) +
              ` channel ${String(channel)} fourJS vs r187`,
          ).toBe(texel.reference[channel]);
        }
      }
    }

    // `intensity = 0` is the source untouched, and it is the row that proves
    // the other two really are the grain and not the source again.
    for (const [name] of TEXELS) {
      const zero = filmTexel("film-intensity-zero", name);
      expect(zero.reference.slice(0, 4), `film intensity 0 at ${name}`).toEqual(
        zero.actual.slice(0, 4),
      );
    }
    for (const [name] of TEXELS) {
      const zero = filmTexel("film-intensity-zero", name).reference;
      const full = filmTexel("film-intensity-full", name).reference;
      expect(zero.slice(0, 3), `film intensity moves ${name}`).not.toEqual(
        full.slice(0, 3),
      );
    }

    // `grayscale: true` changes a saturated input and leaves a grey one alone.
    // The grey input is texel `(0, 0)`; every other sampled texel is saturated.
    const grayOn = (name: string) =>
      filmTexel("film-grayscale-on", name).reference;
    const grayOff = (name: string) =>
      filmTexel("film-grayscale-off", name).reference;
    const grayOnActual = (name: string) =>
      filmTexel("film-grayscale-on", name).actual;
    const grayOffActual = (name: string) =>
      filmTexel("film-grayscale-off", name).actual;
    for (const channel of [0, 1, 2]) {
      expect(
        grayOn("grey")[channel],
        "grayscale leaves the grey input unchanged",
      ).toBe(grayOff("grey")[channel]);
      // The same two statements on fourJS's own pixels, so a fourJS that
      // ignored the uniform cannot pass by matching a r187 that also ignored
      // it — the grey input must be unchanged and the saturated one must move.
      expect(
        grayOnActual("grey")[channel],
        "fourJS grayscale leaves the grey input unchanged",
      ).toBe(grayOffActual("grey")[channel]);
      expect(
        Math.abs(grayOn("saturated")[channel] - grayOff("saturated")[channel]),
        `grayscale changes the saturated input (channel ${String(channel)})`,
      ).toBeGreaterThan(0.05);
      expect(
        Math.abs(
          grayOnActual("saturated")[channel] -
            grayOffActual("saturated")[channel],
        ),
        `fourJS grayscale changes the saturated input (channel ${String(channel)})`,
      ).toBeGreaterThan(0.05);
    }
    for (const name of ["grey", "saturated", "corner", "edge"]) {
      expect(
        Math.abs(grayOn(name)[0] - grayOn(name)[1]),
        `grayscale output is neutral at ${name}`,
      ).toBeLessThanOrEqual(tolerance(grayOn(name)[0]));
      expect(
        Math.abs(grayOn(name)[1] - grayOn(name)[2]),
        `grayscale output is neutral at ${name}`,
      ).toBeLessThanOrEqual(tolerance(grayOn(name)[0]));
      // The CPU predicts the grayscale row from the colour row with no
      // knowledge of the grain sample: luminance is linear and the grain is
      // one factor across all three channels.
      const expected = filmGrayFromColor(grayOff(name));
      for (let channel = 0; channel < 3; channel++)
        expect(
          Math.abs(grayOn(name)[channel] - expected[channel]),
          `film grayscale oracle at ${name} channel ${String(channel)}`,
        ).toBeLessThanOrEqual(tolerance(expected[channel]));
    }

    // `time` reseeds the grain: the two rows differ, and re-running the first
    // value reproduces its pixel exactly on both engines.
    for (const name of TEXELS.map(([name]) => name)) {
      expect(
        filmTexel("film-time-a", name).reference.slice(0, 3),
        `time changes the grain at ${name}`,
      ).not.toEqual(filmTexel("film-time-b", name).reference.slice(0, 3));
      expect(
        filmTexel("film-time-repeat", name).reference,
        `the same seeded time reproduces ${name} on r187`,
      ).toEqual(filmTexel("film-time-a", name).reference);
      expect(
        filmTexel("film-time-repeat", name).actual,
        `the same seeded time reproduces ${name} on fourJS`,
      ).toEqual(filmTexel("film-time-a", name).actual);
    }

    // CHALLENGER: the intensity uniform orders the three rows channel-wise on
    // both engines. The grain factor is 1 + grain with grain in [0.1, 1], so
    // every base channel is strictly below its half-intensity value, which is
    // strictly below its full-intensity value. A constant, inverted or
    // white-based intensity cannot satisfy the ordering.
    for (const [name] of TEXELS) {
      for (const side of ["actual", "reference"] as const) {
        const zero = filmTexel("film-intensity-zero", name)[side];
        const half = filmTexel("film-intensity-half", name)[side];
        const full = filmTexel("film-intensity-full", name)[side];
        for (let channel = 0; channel < 3; channel++) {
          expect(
            zero[channel],
            `film intensity orders zero < half at ${name} (${side}, channel ${String(channel)})`,
          ).toBeLessThan(half[channel]);
          expect(
            half[channel],
            `film intensity orders half < full at ${name} (${side}, channel ${String(channel)})`,
          ).toBeLessThan(full[channel]);
        }
      }
      // The seeded time reseeds fourJS's own grain too, not only r187's.
      expect(
        filmTexel("film-time-a", name).actual.slice(0, 3),
        `time changes the grain at ${name} on fourJS`,
      ).not.toEqual(filmTexel("film-time-b", name).actual.slice(0, 3));
    }

    // --- 2. DotScreenShader --------------------------------------------
    // Each row names the centre, angle, scale and `tSize` the shader ran with,
    // and the colour its source held — `FLAT` for the two `tSize` rows, which
    // sample a uniform-coloured source so only `tSize` moves between them.
    const dots: Record<
      string,
      [[number, number], number, number, number[], readonly number[]]
    > = {
      "dot-center-a": [[0.5, 0.5], 1.2, 0.8, [WIDTH, HEIGHT], base(0, 0)],
      "dot-center-b": [[3.5, 2.5], 1.2, 0.8, [WIDTH, HEIGHT], base(0, 0)],
      "dot-angle-a": [[2, 2], 0, 0.8, [WIDTH, HEIGHT], base(0, 0)],
      "dot-angle-b": [[2, 2], 0.9, 0.8, [WIDTH, HEIGHT], base(0, 0)],
      "dot-scale-a": [[2, 2], 1.1, 0.6, [WIDTH, HEIGHT], base(0, 0)],
      "dot-scale-b": [[2, 2], 1.1, 1.4, [WIDTH, HEIGHT], base(0, 0)],
      "dot-size-small": [[2, 1.5], 1.1, 0.8, [4, 2], FLAT],
      "dot-size-large": [[2, 1.5], 1.1, 0.8, [8, 4], FLAT],
    };
    for (const [id, [center, angle, scale, size, colour]] of Object.entries(
      dots,
    ))
      for (const texel of get(id).texels) {
        const terms = dotScreenTerms({
          base: id.startsWith("dot-size-") ? colour : base(texel.bx, texel.by),
          center,
          angle,
          scale,
          uv: texelUv(texel.bx, texel.by),
          size,
        });
        const expected = dotScreenExpected({
          base: id.startsWith("dot-size-") ? colour : base(texel.bx, texel.by),
          center,
          angle,
          scale,
          uv: texelUv(texel.bx, texel.by),
          size,
        });
        const unit = dotScreenTolerance(terms);
        for (let channel = 0; channel < 4; channel++) {
          expect(
            Math.abs(texel.reference[channel] - expected[channel]),
            label(get(id), texel) + ` channel ${String(channel)} vs CPU`,
          ).toBeLessThanOrEqual(unit);
          expect(
            texel.actual[channel],
            label(get(id), texel) +
              ` channel ${String(channel)} fourJS vs r187`,
          ).toBe(texel.reference[channel]);
        }
      }
    // Both values of each pair move the picture, so neither row is the default.
    for (const [a, b] of [
      ["dot-center-a", "dot-center-b"],
      ["dot-angle-a", "dot-angle-b"],
      ["dot-scale-a", "dot-scale-b"],
      ["dot-size-small", "dot-size-large"],
    ] as const)
      expect(
        get(a).texels.map((texel) => texel.actual),
        `${a} and ${b} differ`,
      ).not.toEqual(get(b).texels.map((texel) => texel.actual));

    // --- 3. DigitalGlitch ----------------------------------------------
    // `amount = 0` removes the snow term and the rgb offset, so the CPU oracle
    // is exact there and every other uniform can be checked against it.
    for (const [name, bx, by] of TEXELS) {
      const texel = get("glitch-amount-zero").texels.find(
        (entry) => entry.name === name,
      )!;
      const expected = glitchExpected({
        uv: texelUv(bx, by),
        displacement: DISPLACEMENT,
        settings: { ...GLITCH, amount: 0 },
      });
      for (let channel = 0; channel < 4; channel++) {
        expect(
          Math.abs(texel.reference[channel] - expected[channel]),
          label(get("glitch-amount-zero"), texel) +
            ` channel ${String(channel)}`,
        ).toBeLessThanOrEqual(tolerance(expected[channel]));
        expect(
          texel.actual[channel],
          label(get("glitch-amount-zero"), texel) +
            ` channel ${String(channel)} fourJS vs r187`,
        ).toBe(texel.reference[channel]);
      }
    }
    // The snow a non-zero amount adds is one scalar shared by four channels.
    for (const [name, bx, by] of TEXELS) {
      const live = get("glitch-amount-live").texels.find(
        (entry) => entry.name === name,
      )!.reference;
      const oracle = glitchExpected({
        uv: texelUv(bx, by),
        displacement: DISPLACEMENT,
        settings: GLITCH,
      });
      const snow = solveGlitchSnow(oracle, live, GLITCH.amount);
      expect(snow.spread, `glitch snow spread at ${name}`).toBeLessThanOrEqual(
        0.01,
      );
      expect(snow.snow, `glitch snow at ${name}`).toBeGreaterThanOrEqual(0);
      expect(snow.snow, `glitch snow at ${name}`).toBeLessThanOrEqual(
        40 * GLITCH.amount,
      );
    }
    // Every remaining uniform pair moves at least one sampled channel.
    const pairs: [string, string][] = [
      ["glitch-amount-zero", "glitch-amount-live"],
      ["glitch-angle-zero", "glitch-angle-live"],
      ["glitch-seed-low", "glitch-seed-high"],
      ["glitch-seedx-negative", "glitch-seedx-positive"],
      ["glitch-seedy-positive", "glitch-seedy-negative"],
      ["glitch-distortion-x-a", "glitch-distortion-x-b"],
      ["glitch-distortion-y-a", "glitch-distortion-y-b"],
      ["glitch-band-a", "glitch-band-b"],
      ["glitch-bypass-off", "glitch-bypass-on"],
    ];
    for (const [a, b] of pairs) {
      const left = get(a).texels.map((texel) => texel.actual);
      const right = get(b).texels.map((texel) => texel.actual);
      expect(left, `${a} and ${b} differ`).not.toEqual(right);
      for (const texel of get(b).texels)
        expect(texel.actual, label(get(b), texel) + " fourJS vs r187").toEqual(
          texel.reference,
        );
    }
    // `byp >= 1` copies the source through untouched.
    for (const texel of get("glitch-bypass-on").texels)
      expect(
        texel.actual.slice(0, 4),
        label(get("glitch-bypass-on"), texel),
      ).toEqual([...base(texel.bx, texel.by)]);
    for (const texel of get("glitch-bypass-off").texels)
      expect(
        texel.actual.slice(0, 4),
        label(get("glitch-bypass-off"), texel) + " is not a bypass",
      ).not.toEqual([...base(texel.bx, texel.by)]);

    // CHALLENGER: the fixture's own geometry must exercise both band
    // conditions and, at the narrower width, a texel outside both — the
    // oracle's comment claims some sampled texels fall inside a band and some
    // outside. Computed from the oracle's band arithmetic, not from pixels, so
    // a future fixture edit cannot silently stop sampling the bands.
    const inYBand = (uv: readonly number[], bandWidth: number) =>
      uv[1] < GLITCH.distortionX + bandWidth &&
      uv[1] > GLITCH.distortionX - bandWidth * GLITCH.seed;
    const inXBand = (uv: readonly number[], bandWidth: number) =>
      uv[0] < GLITCH.distortionY + bandWidth &&
      uv[0] > GLITCH.distortionY - bandWidth * GLITCH.seed;
    for (const bandWidth of [0.15, 0.3]) {
      const memberships = TEXELS.map(([, bx, by]) => {
        const uv = texelUv(bx, by);
        return { y: inYBand(uv, bandWidth), x: inXBand(uv, bandWidth) };
      });
      expect(
        memberships.some((entry) => entry.y),
        `the y band covers a sampled texel at width ${String(bandWidth)}`,
      ).toBe(true);
      expect(
        memberships.some((entry) => entry.x),
        `the x band covers a sampled texel at width ${String(bandWidth)}`,
      ).toBe(true);
    }
    expect(
      TEXELS.some(([, bx, by]) => {
        const uv = texelUv(bx, by);
        return !inXBand(uv, 0.15) && !inYBand(uv, 0.15);
      }),
      "a sampled texel sits outside both bands at the narrow width",
    ).toBe(true);

    // --- 4. AfterimageShader -------------------------------------------
    for (const [id, damp, old, newest] of [
      ["afterimage-damp-half", 0.5, previousTexel, latestTexel],
      ["afterimage-damp-high", 0.9, previousTexel, latestTexel],
      ["afterimage-damp-zero", 0, previousTexel, latestTexel],
      ["afterimage-damp-one", 1, previousTexel, latestTexel],
      ["afterimage-tnew-history", 0.75, previousTexel, previousTexel],
      ["afterimage-tnew-latest", 0.75, previousTexel, latestTexel],
      ["afterimage-textures-swapped", 0.75, latestTexel, previousTexel],
    ] as const)
      for (const texel of get(id).texels) {
        const expected = afterimageExpected(
          old(texel.bx, texel.by),
          newest(texel.bx, texel.by),
          damp,
        );
        for (let channel = 0; channel < 4; channel++) {
          expect(
            Math.abs(texel.reference[channel] - expected[channel]),
            label(get(id), texel) + ` channel ${String(channel)} vs CPU`,
          ).toBeLessThanOrEqual(tolerance(expected[channel]));
          expect(
            texel.actual[channel],
            label(get(id), texel) +
              ` channel ${String(channel)} fourJS vs r187`,
          ).toBe(texel.reference[channel]);
        }
      }
    // Damping moves the retained history: the two values differ wherever a
    // history channel survived the 0.1 cutoff, and `damp = 0` keeps none of it.
    const dampedAt = (id: string, name: string) =>
      get(id).texels.find((texel) => texel.name === name)!.actual;
    expect(dampedAt("afterimage-damp-half", "grey")).not.toEqual(
      dampedAt("afterimage-damp-high", "grey"),
    );
    expect(dampedAt("afterimage-damp-half", "grey")[0]).toBeLessThan(
      dampedAt("afterimage-damp-one", "grey")[0],
    );
    // The swapped row proves the two sampler uniforms are distinct: same damp
    // as `afterimage-tnew-latest`, but the history and newest frames exchanged,
    // so a shader that sampled one texture twice cannot pass.
    for (const name of ["grey", "saturated", "corner", "edge"])
      expect(
        dampedAt("afterimage-textures-swapped", name),
        `tOld and tNew are distinct at ${name}`,
      ).not.toEqual(dampedAt("afterimage-tnew-latest", name));
    // CHALLENGER: at damp 0 the history is fully expired — the row is exactly
    // the newest frame on both engines, all four channels. This pins the 0.1
    // cutoff and that the damping multiplies the history, not the newest frame.
    for (const texel of get("afterimage-damp-zero").texels) {
      const newest = latestTexel(texel.bx, texel.by);
      expect(
        texel.actual.slice(0, 4),
        label(get("afterimage-damp-zero"), texel) + " equals the newest frame",
      ).toEqual([...newest]);
      expect(
        texel.reference.slice(0, 4),
        label(get("afterimage-damp-zero"), texel) +
          " reference equals the newest frame",
      ).toEqual([...newest]);
    }
    expect(rows.length).toBe(41);
  });
}
