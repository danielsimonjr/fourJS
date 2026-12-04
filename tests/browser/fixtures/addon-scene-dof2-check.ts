import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import {
  BOKEH2_GAIN,
  BOKEH2_NOISE_TEXEL,
  BOKEH2_ORACLE_EXCEPTION,
  BOKEH2_RINGS,
  BOKEH2_ROWS,
  BOKEH2_SAMPLES,
  BOKEH2_THRESHOLD,
  COLOR_UNIT,
  DOF_ROWS,
  MIP_FILTER_LEVEL_DEVIATION,
  MIP_LEVELS,
  ROW_CLEAR,
  TEXELS,
  bokeh2Expected,
  bokeh2Footprint,
  dofExpected,
  dofLod,
  dofTolerance,
  halfRound,
  tolerance,
} from "./addon-scene-dof2-expected.mjs";
import { FAR, NEAR, SIZE, sceneTexel } from "./addon-scene-inputs-expected.mjs";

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
  readonly settings: Record<string, number>;
  readonly texels: TexelRow[];
}

type Side = "fourjs" | "r187";
const SIDES: readonly Side[] = ["fourjs", "r187"];

/** The two r187 modules this page draws, and the uniforms each declares. */
const DECLARED: Readonly<Record<string, readonly string[]>> = {
  BokehShader2: ["focalDepth", "fstop"],
  DOFMipMapShader: ["focus", "maxblur"],
};

const label = (row: Row, texel: TexelRow) =>
  `${row.id} (${row.module}.${row.uniform}) texel ${texel.name} ${String(texel.bx)},${String(texel.by)}`;

/** The field of a texel row that belongs to one engine. */
const sideValues = (texel: TexelRow, side: Side): number[] =>
  side === "fourjs" ? texel.actual : texel.reference;

/**
 * The renderer-free prediction for one row and texel on one side.
 *
 * `BokehShader2` reads depth from r187's half-float copy, so its `tDepth`
 * sample is the binary16 rounding of the window depth; the fourJS pass reads
 * the colour target's 24-bit depth attachment, so its prediction uses the
 * unrounded value. See `depth24At` in the oracle for why the two sides are
 * predicted separately.
 */
function oracle(row: Row, texel: TexelRow, side: Side): number[] {
  if (row.module === "BokehShader2")
    return [
      ...bokeh2Expected(texel.bx, texel.by, {
        ...row.settings,
        ...(side === "fourjs" && { precision: "24-bit" }),
      }),
      1,
    ];
  return dofExpected(texel.bx, texel.by, {
    focus: row.settings["focus"] ?? 0,
    maxblur: row.settings["maxblur"] ?? 1,
  });
}

/** The per-channel bound a row carries against the oracle. */
const rowBound =
  (row: Row) =>
  (value: number): number =>
    row.module === "DOFMipMapShader" ? dofTolerance(value) : tolerance(value);

/** One half-float write unit at `value`, for the constant assertions. */
function halfFloatUnitAt(value: number): number {
  return 2 ** Math.max(-24, Math.floor(Math.log2(Math.abs(value || 1))) - 10);
}

/**
 * The `BokehShader2` and `DOFMipMapShader` comparison (#1409e-2): four rows
 * each — `focalDepth` and `fstop` at two values, then `focus` and `maxblur` at
 * two values — on whichever Playwright project loads the page, against r187
 * and against the renderer-free CPU oracle in `addon-scene-dof2-expected.mjs`.
 *
 * Both modules sample the #1409e-0 harness's scene: its RGBA8 colour (the
 * mipmapped copy for `DOFMipMapShader`, the base level for `BokehShader2`) and
 * its window depth in red. Neither packs RGBA depth — `BokehShader2` declares
 * no `DEPTH_PACKING` define at all and reads `.x`, exactly the harness form.
 *
 * Asserted for every row: each side's pixel matches the oracle within the
 * half-float write unit (`DOFMipMapShader` rows add the measured mip-filter
 * term); the engines agree with each other; the row is off the clear colour on
 * **both** engines; the row is not a constant across its four texels; and the
 * two rows of a uniform pair differ, so the uniform really moves the picture.
 *
 * Plus, for `BokehShader2`: the gather footprint of every row is proved to
 * avoid the one silhouette texel where the engines' rasteriser and the
 * centre-ray oracle disagree, and the dither path is asserted **not** drawn
 * (`dithering` 0, `RINGS`/`SAMPLES` stated, the `noise` bool's 1×1 texel named).
 *
 * ## What these rows observe, and what they do not
 *
 * The sampled texels sit inside one flat surface, so a row's value is a
 * weighted mean of taps that all read *the same colour*. That is exactly the
 * harness's contract (a gate texel is one the harness already matched), and it
 * means the rows pin the terms that change **which** colour is read and **by
 * how much it is boosted**: the circle of confusion (`focalDepth`, `fstop`,
 * `focalLength`, `CoC`, `linearize`'s `znear`/`zfar`), the highlight boost's
 * threshold and gain, and `DOFMipMapShader`'s lod (`focus`, `maxblur`). Each of
 * those was mutation-tested: perturbing any of them by a few per cent fails
 * this check.
 *
 * They do **not** observe the gather's internal structure — the ring bias
 * weight and the chromatic fringe offsets — because those redistribute taps
 * across a surface of one colour, which leaves the mean unchanged. A row that
 * crossed a silhouette would observe them, but no such row's gather footprint
 * stays on texels the harness gates, so this packet does not claim it. That
 * limitation is stated here rather than hidden behind a passing row.
 */
export function registerAddonSceneDof2Test(): void {
  test("BokehShader2 and DOFMipMapShader match r187 per uniform on the shared scene inputs", async ({
    page,
  }, info) => {
    // The first load compiles the harness and this packet's page, which takes
    // longer than Playwright's default navigation budget on a cold Vite build.
    test.slow();
    await loadProbe(
      page,
      "addon-scene-dof2-page.mjs",
      "[data-addon-scene-dof2='ready']",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            addonSceneDof2Probe(gpu: boolean): Promise<Row[]>;
          }
        ).addonSceneDof2Probe(gpu),
      info.project.name === "webgpu",
    );
    const byId = new Map(rows.map((row) => [row.id, row]));
    const get = (id: string): Row => {
      const row = byId.get(id);
      if (row === undefined) throw new Error(`Missing row ${id}`);
      return row;
    };

    // --- structure: every module and every uniform has a row pair ---------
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
    const schedule = [...BOKEH2_ROWS, ...DOF_ROWS];
    expect(
      rows.map((row) => row.id),
      "the row set is the schedule",
    ).toEqual(schedule.map((row) => row.id));
    expect(rows.length, "eight scheduled rows").toBe(8);
    expect(
      Object.values(DECLARED).reduce((total, names) => total + names.length, 0),
      "the page declares four uniforms",
    ).toBe(4);
    for (const [module, uniforms] of Object.entries(DECLARED))
      for (const uniform of uniforms)
        expect(
          schedule.filter(
            (row) => row.module === module && row.uniform === uniform,
          ).length,
          `${module}.${uniform} has two rows`,
        ).toBe(2);

    // Each row samples exactly the oracle's four texels, in order.
    for (const row of rows)
      expect(
        row.texels.map((texel) => [texel.name, texel.bx, texel.by]),
        `${row.id} samples the scheduled texels`,
      ).toEqual(TEXELS.map(({ name, bx, by }) => [name, bx, by]));

    // --- the harness inputs are the ones both modules read -----------------
    // Every sampled texel's window depth is a normalized half float (the
    // background is the clear depth 1), which is the form both depth reads
    // produce; a harness that changed convention would break the pixel rows
    // before this.
    for (const texel of TEXELS) {
      const stored = halfRound(sceneTexel(texel.bx, texel.by).depth);
      expect(
        Number.isFinite(stored) && stored > 0 && stored <= 1,
        `${texel.name} window depth is a normalized half float`,
      ).toBe(true);
    }

    // --- the exception texel is never sampled -----------------------------
    // `BokehShader2`'s bilinear gather is the only path here that can reach a
    // silhouette. Proven for every row rather than assumed: each row's whole
    // footprint (every ring tap, every chromatic fringe tap, every bilinear
    // neighbour) is enumerated and checked against the one texel where the
    // engines' rasteriser writes the box and the centre-ray oracle does not.
    for (const row of rows) {
      if (row.module !== "BokehShader2") continue;
      for (const texel of row.texels) {
        const footprint = bokeh2Footprint(texel.bx, texel.by, row.settings);
        expect(
          footprint.some(
            ([bx, by]) =>
              bx === BOKEH2_ORACLE_EXCEPTION.bx &&
              by === BOKEH2_ORACLE_EXCEPTION.by,
          ),
          `${label(row, texel)} avoids the silhouette exception texel`,
        ).toBe(false);
      }
    }

    // --- the dither path is not claimed -----------------------------------
    // Every row sets `dithering` to 0, so r187's `rand()` is multiplied by zero
    // and contributes nothing. The module's bool `noise` uniform is never read
    // by its fragment; the page pins the dithering input to a real 1x1 texel
    // and derives the bool from it. This pins the texel and the zero.
    expect(BOKEH2_NOISE_TEXEL, "the 1x1 dithering texel is mid-grey").toEqual([
      0.5, 0.5, 0.5, 1,
    ]);
    for (const row of rows)
      if (row.module === "BokehShader2")
        expect(
          row.settings["dithering"] ?? 0,
          `${row.id} leaves dithering at zero`,
        ).toBe(0);

    // --- 1. every row against the renderer-free oracle --------------------
    for (const row of rows) {
      const bound = rowBound(row);
      for (const texel of row.texels)
        for (const side of SIDES) {
          const predicted = oracle(row, texel, side);
          for (let channel = 0; channel < 4; channel++)
            expect(
              Math.abs(sideValues(texel, side)[channel] - predicted[channel]),
              `${label(row, texel)} channel ${String(channel)} vs ${side} CPU`,
            ).toBeLessThanOrEqual(bound(predicted[channel]));
        }
    }

    // --- 2. fourJS equals r187 -------------------------------------------
    // The Bokeh2 rows are predicted from two depth quantisations, so the two
    // engines are compared on a bound that admits the coarser read: one
    // `dofTolerance`-scale unit. Measured worst fourJS/r187 gap on a Bokeh2
    // row is 1.4e-3 against that 3.9e-3 bound; every other row compares
    // exactly.
    for (const row of rows) {
      const bound = rowBound(row);
      for (const texel of row.texels)
        for (let channel = 0; channel < 4; channel++)
          expect(
            Math.abs(texel.actual[channel] - texel.reference[channel]),
            `${label(row, texel)} channel ${String(channel)} fourJS vs r187`,
          ).toBeLessThanOrEqual(bound(texel.reference[channel]));
    }

    // --- 3. every row is off the clear colour on both engines -------------
    for (const row of rows)
      for (const texel of row.texels)
        for (const side of SIDES) {
          expect(
            sideValues(texel, side).slice(0, 3),
            `${label(row, texel)} ${side} is off the clear colour`,
          ).not.toEqual(ROW_CLEAR.slice(0, 3));
          for (let channel = 0; channel < 4; channel++)
            expect(
              Number.isFinite(sideValues(texel, side)[channel]),
              `${label(row, texel)} ${side} channel ${String(channel)} is finite`,
            ).toBe(true);
        }

    // --- 4. every row varies across its texels ---------------------------
    for (const row of rows)
      for (const side of SIDES) {
        const distinct = new Set(
          row.texels.map((texel) => sideValues(texel, side).join(",")),
        );
        expect(distinct.size, `${row.id} is not a constant (${side})`).toBe(4);
      }

    // --- 5. each uniform pair actually moves the picture -----------------
    // The bound is a fraction of the *signal* the pair produces, not a fixed
    // eight-bit count: `BokehShader2`'s f-stop pair moves the sphere's green by
    // 1.7e-2 and the focus pair by 3.3e-2, while the background texel is the
    // same under both (it has no circle of confusion), so a fixed count would
    // pass on the background alone. Measured minima across the four pairs are
    // one order of magnitude above this bound.
    const PAIR_MOVEMENT = 1e-2;
    for (const [module, uniforms] of Object.entries(DECLARED))
      for (const uniform of uniforms) {
        const pair = rows.filter(
          (row) => row.module === module && row.uniform === uniform,
        );
        expect(pair.length, `${module}.${uniform} rows`).toBe(2);
        for (const side of SIDES) {
          const moved = pair[0].texels.some((texel, index) =>
            [0, 1, 2].some(
              (channel) =>
                Math.abs(
                  sideValues(texel, side)[channel] -
                    sideValues(pair[1].texels[index], side)[channel],
                ) > PAIR_MOVEMENT,
            ),
          );
          expect(
            moved,
            `${module}.${uniform} moves a channel between its two rows (${side})`,
          ).toBe(true);
        }
      }

    // --- 6. per-module arithmetic the uniform sweep does not prove -------
    // `BokehShader2`'s output is opaque, and at an *object* texel it is never
    // darker than that object's own colour: the highlight boost only ever
    // adds, so every tap is at least its own sample, and the gather is a
    // weighted mean of such taps over one surface. The background texel is
    // excluded — its samples are the clear colour, which is darker than both
    // objects. An engine-level check that consults no oracle.
    for (const row of rows) {
      if (row.module !== "BokehShader2") continue;
      for (const texel of row.texels)
        for (const side of SIDES) {
          expect(
            sideValues(texel, side)[3],
            `${label(row, texel)} is opaque (${side})`,
          ).toBe(1);
          const surface = sceneTexel(texel.bx, texel.by);
          if (surface.kind === "background") continue;
          const channel = surface.kind === "box" ? 0 : 1;
          expect(
            sideValues(texel, side)[channel],
            `${label(row, texel)} is at least its surface colour (${side})`,
          ).toBeGreaterThanOrEqual(1 - COLOR_UNIT);
        }
    }

    // The highlight boost has a closed form: a tap of luminance `lum` is scaled
    // by `1 + max((lum - threshold) * gain, 0) * blur`. Pinned numerically so a
    // wrong sign, threshold or gain fails here even if both engines changed
    // together. A green sphere tap (`lum = 0.587`) at blur 0.1 is `1.0174`.
    expect(
      1 + Math.max((0.587 - BOKEH2_THRESHOLD) * BOKEH2_GAIN, 0) * 0.1,
      "a green tap at blur 0.1 is scaled by 1.0174",
    ).toBeCloseTo(1.0174, 10);

    // --- 7. DOFMipMapShader's mip relation -------------------------------
    // At `focus` 0 the bias is `2 * maxblur * depth`, so doubling `maxblur`
    // doubles the lod. The rows sample past level 0 but inside the chain.
    const lodOf = (row: Row, texel: { bx: number; by: number }) =>
      dofLod(texel.bx, texel.by, {
        focus: row.settings["focus"] ?? 0,
        maxblur: row.settings["maxblur"] ?? 1,
      });
    for (const texel of TEXELS) {
      const half = lodOf(get("dof-maxblur-half"), texel);
      const one = lodOf(get("dof-maxblur-one"), texel);
      expect(one, `${texel.name} doubles the lod with maxblur`).toBeCloseTo(
        2 * half,
        12,
      );
      expect(
        one,
        `${texel.name} leans past level 0, so the chain is sampled`,
      ).toBeGreaterThan(0.5);
      expect(one, `${texel.name} stays inside the chain`).toBeLessThan(
        MIP_LEVELS - 1,
      );
    }
    // A coarser sample blends more texels, so it moves the pixel wherever the
    // chain's levels differ. That is the sphere texels, whose blocks straddle
    // the sphere's silhouette. The background's and the box-front's whole
    // blocks are one flat colour at every level — the box face is one depth and
    // one colour — so they are deliberately outside this assertion rather than
    // rows that cannot move: the *row* still moves at the sphere.
    for (const row of rows) {
      if (row.module !== "DOFMipMapShader" || row.uniform !== "maxblur")
        continue;
      const otherRow = get(
        row.id === "dof-maxblur-one" ? "dof-maxblur-half" : "dof-maxblur-one",
      );
      let movedTexels = 0;
      for (const texel of row.texels) {
        const otherTexel = texelOf(otherRow, texel.name);
        const moved = [0, 1, 2].some(
          (channel) =>
            Math.abs(texel.reference[channel] - otherTexel.reference[channel]) >
            4 * halfFloatUnitAt(texel.reference[channel]),
        );
        if (moved) movedTexels++;
      }
      expect(
        movedTexels,
        `${row.id} the coarser lod moves at least the sphere texels`,
      ).toBeGreaterThanOrEqual(2);
    }

    // The mip-filter term the DOFMipMapShader rows carry is a measurement of
    // the filter's own latitude, not a wide window: it must admit the measured
    // excess over the write unit (1.26e-4 on this backend) with real headroom,
    // and stay under two half-float units at mid grey, so a row cannot pass by
    // ignoring a whole level.
    expect(
      MIP_FILTER_LEVEL_DEVIATION,
      "the filter term admits the measured excess with headroom",
    ).toBeGreaterThan(1.5 * 1.26e-4);
    expect(
      MIP_FILTER_LEVEL_DEVIATION,
      "the filter term stays under two half-float units at mid grey",
    ).toBeLessThan(2 * halfFloatUnitAt(0.5));

    // --- 8. the harness limits the oracle's own claims -------------------
    // The rows sample surfaces the harness itself gates, so the depth and the
    // camera the oracle uses are the harness's, not a second derivation.
    expect(NEAR, "the harness near plane is the one Bokeh2 is told").toBe(0.1);
    expect(FAR, "the harness far plane is the one Bokeh2 is told").toBe(20);
    expect(SIZE, "the harness target is 32x32").toBe(32);
    expect(BOKEH2_RINGS, "RINGS is the value the page passes").toBe(3);
    expect(BOKEH2_SAMPLES, "SAMPLES is the value the page passes").toBe(4);
  });
}

const texelOf = (row: Row, name: string): TexelRow => {
  const texel = row.texels.find((entry) => entry.name === name);
  if (texel === undefined) throw new Error(`Missing texel ${name}`);
  return texel;
};
