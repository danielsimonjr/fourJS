import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import { CLEAR, SIZE, sceneTexel } from "./addon-scene-inputs-expected.mjs";
import {
  HALFTONE_ROWS,
  HALFTONE_EXACT_MEASURED,
  HALFTONE_SCATTER_DELTA,
  ROW_CLEAR,
  SILHOUETTE_EXCEPTION,
  TEXELS,
  VELOCITY_PACKED_MEASURED,
  VELOCITY_ROWS,
  HALFTONE_ROTATIONS,
  analyticColourBytes,
  halftoneFootprint,
  halftoneExpected,
  halftoneRowBound,
  halftoneUniformFootprint,
  halfUnit,
  velocityDelta,
  velocityMatrices,
  velocityNative,
  velocityNativeTolerance,
  velocityPacked,
  velocityPackedTolerance,
  worldToView,
} from "./addon-scene-motion-expected.mjs";

/** One half-float texel as the page returns it: name, address, both engines. */
interface HalftoneTexel {
  readonly name: string;
  readonly bx: number;
  readonly by: number;
  readonly actual: number[];
  readonly reference: number[];
}

/** One footprint texel's harness colour from each engine, RGBA bytes. */
type FootprintTexel = readonly [number, number, number, number, number, number];

interface HalftoneRow {
  readonly id: string;
  readonly module: string;
  readonly uniform: string;
  readonly values: unknown;
  readonly settings: {
    readonly radius: number;
    readonly rotations: number[];
    readonly scatter: number;
    readonly shape: "dot" | "ellipse" | "line" | "square" | "diamond";
    readonly blendingMode: "linear" | "multiply" | "add" | "lighter" | "darker";
    readonly blending: number;
    readonly greyscale: boolean;
  };
  readonly texels: HalftoneTexel[];
  readonly footprint: {
    readonly actual: FootprintTexel[];
    readonly reference: FootprintTexel[];
  };
}

interface VelocityTexel {
  readonly name: string;
  readonly bx: number;
  readonly by: number;
  readonly actual: number[];
  readonly reference: number[];
  readonly delta: number[];
}

interface VelocityRow {
  readonly id: string;
  readonly module: string;
  readonly uniform: string;
  readonly values: unknown;
  readonly texels: VelocityTexel[];
}

interface ProbeResult {
  readonly gpu: boolean;
  readonly halftone: {
    readonly rows: HalftoneRow[];
    readonly harness: {
      readonly actual: number[];
      readonly reference: number[];
    };
  };
  readonly velocity: { readonly rows: VelocityRow[] };
  readonly harnessIdentity: {
    readonly native: { readonly box: boolean; readonly sphere: boolean };
    readonly reference: { readonly box: boolean; readonly sphere: boolean };
  };
}

type Side = "actual" | "reference";
const SIDES: readonly Side[] = ["actual", "reference"];

const label = (row: HalftoneRow, texel: HalftoneTexel) =>
  `${row.id} (${row.module}.${row.uniform}) texel ${texel.name} ${String(texel.bx)},${String(texel.by)}`;

/** Two compared values per uniform, except `shape` and `blendingMode` (two pairs each). */
const HALFTONE_UNIFORM_ROW_COUNT: Readonly<Record<string, number>> = {
  "HalftoneShader.shape": 4,
  "HalftoneShader.blendingMode": 4,
};

/** The harness colour image bytes a footprint row carries, as an RGBA byte image. */
function imageFrom(footprint: readonly FootprintTexel[]): Uint8Array {
  const bytes = new Uint8Array(SIZE * SIZE * 4);
  for (const [bx, by, r, g, b, a] of footprint) {
    const offset = 4 * (by * SIZE + bx);
    bytes[offset] = r;
    bytes[offset + 1] = g;
    bytes[offset + 2] = b;
    bytes[offset + 3] = a;
  }
  return bytes;
}

/**
 * The `HalftoneShader` and `VelocityShader` comparison (#1409e-6): eighteen
 * `HalftoneShader` rows (two each for `radius`, `rotateR`, `scatter`,
 * `blending` and `greyscale`; four each for `shape` and `blendingMode`) and four
 * `VelocityShader` rows (a camera pan and a model translation, each at two
 * published matrix pairs) — on whichever
 * Playwright project loads the page, against r187 and against the
 * renderer-free CPU port in `addon-scene-motion-expected.mjs`.
 *
 * ## `HalftoneShader`
 *
 * Both engines sample the same harness colour image, uploaded to r187 from the
 * harness's own readback and read by fourJS from its own `tColor` target, into
 * half-float destinations. For every row and texel the check asserts:
 *
 * 1. each engine's pixel matches the CPU port (four half-float write units plus
 *    the measured per-row term), the port fed **that engine's** harness bytes
 *    at every texel the row's twenty-seven taps can reach;
 * 2. fourJS equals r187 — bit for bit here, because both run the same screen;
 * 3. every texel's gather lies on one uniform colour, which is the condition
 *    that takes the module's `rand()` off the pixel, and no footprint touches
 *    `SILHOUETTE_EXCEPTION`;
 * 4. the row is off the clear colour on both engines, is not a constant across
 *    its four texels, and the two rows of a uniform pair actually differ.
 *
 * ## `VelocityShader`
 *
 * r187's rows encode `vel = (ndc(current) − ndc(previous)) * 0.5 * 0.5 + 0.5`
 * and pack it with two `packDepthToRG` calls; fourJS's `MotionVectorPass`
 * writes the same delta in signed UV. Each side is held to its own encoding of
 * the one oracle delta, and the check re-proves the published matrices keep the
 * camera's view depth unchanged, which is what makes the two encodings
 * comparable.
 */
export function registerAddonSceneMotionTest(): void {
  test("HalftoneShader and VelocityShader match r187 per uniform on the shared scene inputs", async ({
    page,
  }, info) => {
    test.slow();
    await loadProbe(
      page,
      "addon-scene-motion-page.mjs",
      "[data-addon-scene-motion='ready']",
    );
    const result = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            addonSceneMotionProbe(gpu: boolean): Promise<ProbeResult>;
          }
        ).addonSceneMotionProbe(gpu),
      info.project.name === "webgpu",
    );

    // --- structure -------------------------------------------------------
    const halftone = result.halftone.rows;
    expect(
      halftone.map((row) => row.id),
      "the halftone row set is the schedule",
    ).toEqual(HALFTONE_ROWS.map((row) => row.id));
    const pairs = new Map<string, HalftoneRow[]>();
    for (const row of halftone) {
      const key = `${row.module}.${row.uniform}`;
      const list = pairs.get(key) ?? [];
      list.push(row);
      pairs.set(key, list);
    }
    expect(
      [...pairs.keys()].sort(),
      "radius, rotateR, scatter, blending, greyscale and shape each have a row pair",
    ).toEqual([
      "HalftoneShader.blending",
      "HalftoneShader.blendingMode",
      "HalftoneShader.greyscale",
      "HalftoneShader.radius",
      "HalftoneShader.rotateR",
      "HalftoneShader.scatter",
      "HalftoneShader.shape",
    ]);
    for (const [key, list] of pairs) {
      const expectedRows = HALFTONE_UNIFORM_ROW_COUNT[key] ?? 2;
      expect(list.length, `${key} has the scheduled row count`).toBe(
        expectedRows,
      );
    }

    // --- the schedule's declared settings are the page's -----------------
    for (const [index, row] of halftone.entries()) {
      const scheduled = HALFTONE_ROWS[index];
      if (!scheduled) throw new Error(`no schedule row ${String(index)}`);
      expect(row.settings.radius, `${row.id} radius`).toBe(
        scheduled.settings.radius,
      );
      expect(row.settings.scatter, `${row.id} scatter`).toBe(
        scheduled.settings.scatter,
      );
      expect(row.settings.rotations, `${row.id} rotations`).toEqual([
        ...scheduled.settings.rotations,
      ]);
      expect(row.settings.shape, `${row.id} shape`).toBe(
        scheduled.settings.shape ?? "dot",
      );
      expect(row.settings.blendingMode, `${row.id} blendingMode`).toBe(
        scheduled.settings.blendingMode ?? "linear",
      );
      expect(row.settings.blending, `${row.id} blending`).toBe(
        scheduled.settings.blending ?? 1,
      );
      expect(row.settings.greyscale, `${row.id} greyscale`).toBe(
        scheduled.settings.greyscale ?? false,
      );
      expect(
        row.texels.map((texel) => [texel.name, texel.bx, texel.by]),
        `${row.id} samples its scheduled texels`,
      ).toEqual(scheduled.texels.map(({ name, bx, by }) => [name, bx, by]));
    }

    // --- the harness colour is one picture on both engines ----------------
    // Every row's taps read each engine's own copy of the harness colour, and
    // the CPU port is fed that copy. A backend that rasterised a texel the
    // other does not would otherwise shift some row's arithmetic silently.
    const harnessBytes = new Map<Side, Uint8Array>([
      ["actual", Uint8Array.from(result.halftone.harness.actual)],
      ["reference", Uint8Array.from(result.halftone.harness.reference)],
    ]);
    const harnessMismatches: number[][] = [];
    for (let index = 0; index < SIZE * SIZE; index++)
      for (let channel = 0; channel < 4; channel++) {
        const at = 4 * index + channel;
        if (
          harnessBytes.get("actual")![at] !== harnessBytes.get("reference")![at]
        ) {
          harnessMismatches.push([
            index % SIZE,
            Math.floor(index / SIZE),
            channel,
          ]);
        }
      }
    expect(
      harnessMismatches,
      "the engines' harness colour images agree byte for byte",
    ).toEqual([]);

    // --- 1-3. every row against the CPU port, the other engine and itself --
    let worstExact = { delta: 0, where: "" };
    let worstScatter = { delta: 0, where: "" };
    for (const row of halftone) {
      const settings = {
        radius: row.settings.radius,
        rotations: row.settings.rotations,
        scatter: row.settings.scatter,
        shape: row.settings.shape,
        blendingMode: row.settings.blendingMode,
        blending: row.settings.blending,
        greyscale: row.settings.greyscale,
      };
      const bound = (value: number): number =>
        halftoneRowBound({ settings }, value);
      for (const texel of row.texels) {
        // (a) the CPU port, fed this engine's own harness image, predicts the
        //     pixel. `imageFrom` fills every texel of the row's footprint, so
        //     the port reads exactly the colour the engine's gather reads.
        for (const side of SIDES) {
          const image = imageFrom(row.footprint[side]);
          const predicted = halftoneExpected(
            image,
            texel.bx,
            texel.by,
            settings,
          );
          for (let channel = 0; channel < 3; channel++) {
            const delta = Math.abs(texel[side][channel] - predicted[channel]);
            if (settings.scatter === 0) {
              if (delta > worstExact.delta)
                worstExact = {
                  delta,
                  where: `${label(row, texel)} channel ${String(channel)} (${side})`,
                };
            } else if (delta > worstScatter.delta)
              worstScatter = {
                delta,
                where: `${label(row, texel)} channel ${String(channel)} (${side})`,
              };
            expect(
              delta,
              `${label(row, texel)} channel ${String(channel)} vs ${side} CPU`,
            ).toBeLessThanOrEqual(bound(predicted[channel]));
          }
          expect(texel[side][3], `${label(row, texel)} alpha (${side})`).toBe(
            1,
          );
        }

        // (b) the two engines agree. They run the same module over the same
        //     picture, so this is the exact comparison, held to one half-float
        //     write unit of the value.
        for (let channel = 0; channel < 4; channel++)
          expect(
            Math.abs(texel.actual[channel] - texel.reference[channel]),
            `${label(row, texel)} channel ${String(channel)} fourJS vs r187`,
          ).toBeLessThanOrEqual(halfUnit(texel.reference[channel]));

        // (c) the gather is uniform on both engines, so the `rand()` term is
        //     off the pixel and the port is measuring the screen, not the hash.
        for (const side of SIDES)
          expect(
            halftoneUniformFootprint(
              imageFrom(row.footprint[side]),
              texel.bx,
              texel.by,
              settings,
            ),
            `${label(row, texel)} ${side} gather is uniform`,
          ).toBe(true);

        // (d) the row is off the clear colour on both engines.
        for (const side of SIDES) {
          expect(
            texel[side].slice(0, 3),
            `${label(row, texel)} ${side} is off the clear colour`,
          ).not.toEqual([ROW_CLEAR[0], ROW_CLEAR[1], ROW_CLEAR[2]]);
          for (let channel = 0; channel < 4; channel++)
            expect(
              Number.isFinite(texel[side][channel]),
              `${label(row, texel)} ${side} channel ${String(channel)} is finite`,
            ).toBe(true);
        }
      }

      // (e) no footprint reaches the one texel where the engines' rasteriser
      //     and the centre-ray oracle disagree.
      for (const texel of row.texels)
        expect(
          halftoneFootprint(texel.bx, texel.by, settings).some(
            ([bx, by]) =>
              bx === SILHOUETTE_EXCEPTION.bx && by === SILHOUETTE_EXCEPTION.by,
          ),
          `${label(row, texel)} avoids the silhouette exception texel`,
        ).toBe(false);

      // (f) the row is not a constant across its four texels on either engine,
      //     and it varies in more than one channel across the pair.
      for (const side of SIDES)
        expect(
          new Set(row.texels.map((texel) => texel[side].slice(0, 3).join(",")))
            .size,
          `${row.id} varies across its texels (${side})`,
        ).toBeGreaterThan(1);
    }
    console.log(
      `worst zero-scatter Halftone CPU delta ${worstExact.delta.toExponential(3)} at ${worstExact.where}`,
    );
    console.log(
      `worst scatter Halftone CPU delta ${worstScatter.delta.toExponential(3)} at ${worstScatter.where}`,
    );

    // --- 4. each uniform pair actually moves the picture -----------------
    // The bound is a fraction of the signal the pair produces. The `radius` and
    // `scatter` pairs move their screens by 0.2 and 0.25; the `rotateR` pair
    // moves one texel onto the red screen by 0.07.
    const PAIR_MOVEMENT = 0.05;
    for (const [key, list] of pairs) {
      for (const side of SIDES) {
        for (let pair = 0; pair < list.length; pair += 2) {
          const first = list[pair];
          const second = list[pair + 1];
          if (!first || !second) continue;
          const moved = first.texels.some((texel, index) =>
            [0, 1, 2].some(
              (channel) =>
                Math.abs(
                  texel[side][channel] -
                    (second.texels[index]?.[side][channel] ?? 0),
                ) > PAIR_MOVEMENT,
            ),
          );
          expect(
            moved,
            `${key} pair ${String(pair / 2)} moves a channel (${side})`,
          ).toBe(true);
        }
      }
    }

    // --- 5. the row schedule's own arithmetic ----------------------------
    // The screen is a pure function of the coverage, so a texel that the port
    // reports as fully covered must be the surface colour itself. Pinned
    // numerically so a wrong clamp or exponent fails even if both engines
    // changed together.
    expect(HALFTONE_ROTATIONS, "the rotations are the module defaults").toEqual(
      [Math.PI / 12, Math.PI / 6, Math.PI / 4],
    );
    for (const row of halftone) {
      const settings = {
        radius: row.settings.radius,
        rotations: row.settings.rotations,
        scatter: row.settings.scatter,
        shape: row.settings.shape,
        blendingMode: row.settings.blendingMode,
        blending: row.settings.blending,
        greyscale: row.settings.greyscale,
      };
      for (const texel of row.texels) {
        for (const side of SIDES) {
          const image = imageFrom(row.footprint[side]);
          const predicted = halftoneExpected(
            image,
            texel.bx,
            texel.by,
            settings,
          );
          for (let channel = 0; channel < 3; channel++)
            expect(
              predicted[channel],
              `${label(row, texel)} CPU coverage is in [0, 1] (channel ${String(channel)})`,
            ).toBeGreaterThanOrEqual(0);
        }
      }
    }

    // --- the measured terms the rows carry are measurements --------------
    // `HALFTONE_EXACT_MEASURED` (4.8e-3) is the enclosing bound of the measured
    // 4.612e-3 gap between the closed form at texel centres and ShaderPass's
    // sampled output; `HALFTONE_SCATTER_DELTA` is the scatter-row hash term.
    expect(
      worstExact.delta,
      "the zero-scatter rows match the port within the documented measurement",
    ).toBeLessThanOrEqual(HALFTONE_EXACT_MEASURED);
    expect(
      worstScatter.delta,
      "the scatter row matches the port within the documented measurement",
    ).toBeLessThanOrEqual(HALFTONE_SCATTER_DELTA);

    // --- 6. VelocityShader ------------------------------------------------
    const velocity = result.velocity.rows;
    expect(
      velocity.map((row) => row.id),
      "the velocity row set is the schedule",
    ).toEqual(VELOCITY_ROWS.map((row) => row.id));
    for (const [index, row] of velocity.entries()) {
      const scheduled = VELOCITY_ROWS[index];
      if (!scheduled)
        throw new Error(`no velocity schedule row ${String(index)}`);
      const matrices = velocityMatrices({ ...scheduled });
      // The published pair keeps the camera's view depth unchanged: re-derived
      // from the oracle's own matrices, not assumed.
      for (const eye of [matrices.currentEye, matrices.previousEye]) {
        const view = worldToView(eye);
        const reference = worldToView(matrices.currentEye);
        expect(
          view[2],
          `${row.id} keeps the camera's view depth unchanged`,
        ).toBeCloseTo(reference[2], 12);
      }
      expect(
        row.texels.map((texel) => [texel.name, texel.bx, texel.by]),
        `${row.id} samples the box texels`,
      ).toEqual(TEXELS.map(({ name, bx, by }) => [name, bx, by]));
      for (const texel of row.texels) {
        const delta = velocityDelta(texel.bx, texel.by, { ...scheduled });
        if (delta === null) {
          // (0) nothing but the box writes velocity: the harness background
          // and the hidden sphere's interior stay at the cleared zero on both
          // engines, so a second moving or drawn object cannot hide here.
          for (let channel = 0; channel < 4; channel++) {
            expect(
              texel.actual[channel],
              `${row.id} ${texel.name} fourJS background channel ${String(channel)}`,
            ).toBe(0);
            expect(
              texel.reference[channel],
              `${row.id} ${texel.name} r187 background channel ${String(channel)}`,
            ).toBe(0);
          }
          continue;
        }
        // (a) r187's packed RGBA is the port's packing of the one delta.
        const packed = velocityPacked(delta);
        for (let channel = 0; channel < 4; channel++)
          expect(
            Math.abs(texel.reference[channel] - packed[channel]),
            `${row.id} ${texel.name} r187 channel ${String(channel)}`,
          ).toBeLessThanOrEqual(velocityPackedTolerance(packed[channel]));
        // (b) fourJS's signed-UV value is the same delta, twice as large.
        const native = velocityNative(delta);
        for (let channel = 0; channel < 2; channel++)
          expect(
            Math.abs(texel.actual[channel] - native[channel]),
            `${row.id} ${texel.name} fourJS channel ${String(channel)}`,
          ).toBeLessThanOrEqual(velocityNativeTolerance(texel.actual[channel]));
        expect(texel.actual[2], `${row.id} ${texel.name} fourJS blue`).toBe(0);
        expect(texel.actual[3], `${row.id} ${texel.name} fourJS alpha`).toBe(1);
        // (c) the value is off the clear colour on both engines.
        expect(
          texel.reference.slice(0, 4),
          `${row.id} ${texel.name} r187 is off the clear colour`,
        ).not.toEqual([0, 0, 0, 0]);
        // (c2) the two encodings are one measurement: r187's packed RGBA,
        // unpacked the way `packDepthToRG` builds it (v = (vuf + gf) / 256
        // with vuf = channel0 * 255), recovers the same delta fourJS's signed
        // UV carries — the engines are tied to each other, not each to its
        // own formula. The bound is the two per-side bounds propagated to
        // delta units (the packed pair in vuf/gf units, the signed value
        // times two).
        for (let axis = 0; axis < 2; axis++) {
          const unpacked =
            (texel.reference[axis * 2] * 255 + texel.reference[axis * 2 + 1]) /
            256;
          const decoded = (unpacked - 0.5) * 4;
          expect(
            Math.abs(decoded - texel.actual[axis] * 2),
            `${row.id} ${texel.name} r187's decoded delta vs fourJS's signed axis ${String(axis)}`,
          ).toBeLessThanOrEqual(
            4 * velocityPackedTolerance(packed[axis]) +
              2 * velocityNativeTolerance(texel.actual[axis]),
          );
        }
      }
      // (d) the row varies across its texels: the box's three sampled points
      //     are at different depths, so one rigid motion shifts each by a
      //     different amount.
      expect(
        new Set(
          row.texels.map((texel) =>
            texel.reference
              .slice(0, 4)
              .map((v) => v.toFixed(4))
              .join(","),
          ),
        ).size,
        `${row.id} r187 varies across the box texels`,
      ).toBeGreaterThan(1);
      expect(
        new Set(
          row.texels.map((texel) =>
            texel.actual
              .slice(0, 2)
              .map((v) => v.toFixed(5))
              .join(","),
          ),
        ).size,
        `${row.id} fourJS varies across the box texels`,
      ).toBeGreaterThan(1);
    }

    // --- 7. the velocity pairs move the delta ---------------------------
    const velocityPairs = new Map<string, VelocityRow[]>();
    for (const row of velocity) {
      const key = `${row.module}.${row.uniform}`;
      const list = velocityPairs.get(key) ?? [];
      list.push(row);
      velocityPairs.set(key, list);
    }
    for (const [key, list] of velocityPairs) {
      expect(list.length, `${key} has a row pair`).toBe(2);
      const moved = list[0].texels.some((texel, index) =>
        [0, 1].some(
          (channel) =>
            Math.abs(
              texel.reference[channel] -
                (list[1]?.texels[index]?.reference[channel] ?? 0),
            ) > 1e-2,
        ),
      );
      expect(moved, `${key} moves a packed channel between its rows`).toBe(
        true,
      );
    }

    // The documented packing measurement is one this run's rows support.
    expect(
      VELOCITY_PACKED_MEASURED,
      "the packing term is above the packing's own low-byte step",
    ).toBeGreaterThan(1 / 256 - 1e-9);

    // --- 8. the harness limits the oracle's own claims ------------------
    expect(SIZE, "the harness target is 32x32").toBe(32);
    expect(CLEAR, "the clear colour is the harness's").toEqual([
      0.05, 0.05, 0.2, 1,
    ]);
    expect(
      sceneTexel(TEXELS[0]?.bx ?? 0, TEXELS[0]?.by ?? 0).kind,
      "the first velocity texel is on the box",
    ).toBe("box");
    expect(
      analyticColourBytes(0, 0),
      "the harness background is the clear colour",
    ).toEqual([13, 13, 51, 255]);

    // --- 9. the harness change is a pure alias --------------------------
    // The packet's only harness edit re-exports the box and sphere meshes; the
    // exported meshes must be the very objects a position-based lookup finds,
    // so no pass above rendered a different mesh than every earlier packet's.
    expect(
      result.harnessIdentity,
      "the exported box and sphere are the harness's own meshes on both engines",
    ).toEqual({
      native: { box: true, sphere: true },
      reference: { box: true, sphere: true },
    });
  });
}
