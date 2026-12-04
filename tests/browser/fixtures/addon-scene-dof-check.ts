import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import {
  DOF_BACKGROUND_TEXEL,
  DOF_ROWS,
  DOF_TEXELS,
  dofExpected,
} from "./addon-scene-dof-expected.mjs";
import {
  CLEAR,
  floatTolerance,
  halfFloatUnit,
} from "./addon-scene-inputs-expected.mjs";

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

/** The uniforms each module varies, two values per row pair. */
const DECLARED: Record<string, readonly string[]> = {
  BokehShader: ["focus", "aperture", "maxblur"],
  DepthLimitedBlurShader: ["sampleWeights", "depthCutoff"],
};

/** The uniforms each module pins to the harness instead of varying. */
const PINNED: Record<string, readonly string[]> = {
  BokehShader: ["tColor", "tDepth", "aspect", "nearClip", "farClip"],
  DepthLimitedBlurShader: [
    "tDiffuse",
    "tDepth",
    "size",
    "sampleUvOffsets",
    "cameraNear",
    "cameraFar",
    "KERNEL_RADIUS",
  ],
};

const label = (row: Row, texel: TexelRow) =>
  `${row.id} (${row.module}.${row.uniform}) texel ${texel.name} ${String(texel.bx)},${String(texel.by)}`;

const channels = (texel: TexelRow, side: "actual" | "reference") =>
  texel[side].slice(0, 3);

const offClear = (texel: TexelRow, side: "actual" | "reference") =>
  channels(texel, side).some(
    (value, c) => Math.abs(value - CLEAR[c]) > 1 / 255,
  );

/**
 * The #1409e-1 depth-of-field comparison: r187 `BokehShader` and
 * `DepthLimitedBlurShader` drawn per uniform over the shared scene-input
 * harness, on whichever Playwright project loads the page.
 *
 * Five things are asserted for every row and sampled channel:
 *
 * 1. the CPU oracle in `addon-scene-dof-expected.mjs` (which imports no
 *    renderer) predicts each engine's pixel within two half-float write
 *    units — the engines' stored defocus depth is the half-rounded oracle
 *    depth itself, so what remains is float32 association noise and the
 *    possibility of landing on either side of a write-rounding midpoint;
 * 2. fourJS and r187 agree within one half-float write unit — both consume
 *    the same harness textures, so only shader-arithmetic association
 *    differs;
 * 3. the object-gate rows are off the clear colour on both engines, so
 *    neither side can pass by drawing nothing;
 * 4. the rows vary across the sampled texels and move when their uniform
 *    moves, so neither engine could pass by ignoring the uniform or by
 *    returning a constant;
 * 5. the pinned uniforms really are pinned: every Bokeh row keeps the
 *    harness's aspect 1 (with nearClip/farClip at the harness camera, pinned
 *    to the page source by the package test), every depth-limited row keeps
 *    the shader's own `KERNEL_RADIUS` 4, and the depth-limited far-plane
 *    discard leaves the clear colour at the background gate on both engines.
 */
export function registerAddonSceneDofTest(): void {
  test("bokeh and depth-limited blur match r187 per uniform on the scene-input harness", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "addon-scene-dof-page.mjs",
      "[data-addon-scene-dof='ready']",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            addonSceneDofProbe(gpu: boolean): Promise<Row[]>;
          }
        ).addonSceneDofProbe(gpu),
      info.project.name === "webgpu",
    );

    // The page draws exactly the oracle's schedule, in order.
    expect(
      rows.map((row) => row.id),
      "the drawn rows match the schedule",
    ).toEqual(DOF_ROWS.map((row) => row.id));
    for (const [module, uniforms] of Object.entries(DECLARED)) {
      expect(
        rows.some((row) => row.module === module),
        `${module} has rows`,
      ).toBe(true);
      for (const uniform of uniforms)
        expect(
          rows.filter((row) => row.module === module && row.uniform === uniform)
            .length,
          `${module}.${uniform} has a row pair`,
        ).toBe(2);
      for (const pinned of PINNED[module])
        expect(
          DOF_ROWS.filter((row) => row.module === module).every(
            (row) => !row.uniform.startsWith(pinned),
          ),
          `${module}.${pinned} stays pinned, not varied`,
        ).toBe(true);
    }
    // Every row carries the same texel set, in the oracle's order.
    for (const row of rows)
      expect(
        row.texels.map((texel) => [texel.name, texel.bx, texel.by]),
      ).toEqual(
        [...DOF_TEXELS, DOF_BACKGROUND_TEXEL].map(({ name, bx, by }) => [
          name,
          bx,
          by,
        ]),
      );

    // --- 1. every row against the renderer-free oracle -------------------
    for (const row of rows) {
      const schedule = DOF_ROWS.find((entry) => entry.id === row.id);
      if (schedule === undefined) throw new Error(`Unscheduled row ${row.id}`);
      expect(row.settings).toEqual(schedule.settings);
      for (const texel of row.texels) {
        const oracle = dofExpected(texel.bx, texel.by, schedule);
        for (const side of ["actual", "reference"] as const) {
          expect(texel[side].length, label(row, texel)).toBe(4);
          for (let channel = 0; channel < 4; channel++)
            expect(
              Math.abs(texel[side][channel] - oracle[channel]),
              `${label(row, texel)} channel ${String(channel)} (${side}) vs CPU`,
            ).toBeLessThanOrEqual(floatTolerance(oracle[channel]));
        }
      }
    }

    // --- 2. fourJS equals r187 -------------------------------------------
    for (const row of rows)
      for (const texel of row.texels)
        for (let channel = 0; channel < 4; channel++)
          expect(
            Math.abs(texel.actual[channel] - texel.reference[channel]),
            `${label(row, texel)} channel ${String(channel)} fourJS vs r187`,
          ).toBeLessThanOrEqual(halfFloatUnit(texel.reference[channel]));

    // --- 3. the object-gate rows are off the clear colour ----------------
    for (const row of rows)
      for (const texel of row.texels.filter(
        (entry) => entry.name !== DOF_BACKGROUND_TEXEL.name,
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

    // --- 3a. the depth-limited far-plane discard is the clear ------------
    // At the background gate the shader discards, so the destination keeps
    // the clear colour on both engines — the row that proves the discard
    // fired rather than the blur sampling the background.
    const discardRows = rows.filter(
      (row) => row.module === "DepthLimitedBlurShader",
    );
    expect(discardRows.length, "the depth-limited rows exist").toBeGreaterThan(
      0,
    );
    for (const row of discardRows) {
      const background = row.texels.find(
        (texel) => texel.name === DOF_BACKGROUND_TEXEL.name,
      );
      if (background === undefined) throw new Error("Missing background texel");
      for (let c = 0; c < 3; c++) {
        expect(
          Math.abs(background.actual[c] - CLEAR[c]),
          `${row.id} discard keeps the clear (fourJS) channel ${String(c)}`,
        ).toBeLessThanOrEqual(1 / 255);
        expect(
          Math.abs(background.reference[c] - CLEAR[c]),
          `${row.id} discard keeps the clear (r187) channel ${String(c)}`,
        ).toBeLessThanOrEqual(1 / 255);
      }
    }

    // --- 4. the rows vary ------------------------------------------------
    for (const row of rows) {
      const distinct = (values: number[][]) =>
        new Set(
          values.map((value) =>
            value.map((channel) => channel.toFixed(6)).join(),
          ),
        ).size;
      expect(
        distinct(row.texels.map((texel) => texel.reference)),
        `${row.id} varies across texels (r187)`,
      ).toBeGreaterThan(1);
      expect(
        distinct(row.texels.map((texel) => texel.actual)),
        `${row.id} varies across texels (fourJS)`,
      ).toBeGreaterThan(1);
    }
    const groups = new Map<string, Row[]>();
    for (const row of rows) {
      const key = `${row.module}.${row.uniform}`;
      const list = groups.get(key) ?? [];
      list.push(row);
      groups.set(key, list);
    }
    for (const [key, list] of groups) {
      expect(list.length, `${key} has at least two rows`).toBe(2);
      for (let a = 0; a < list.length; a++)
        for (let b = a + 1; b < list.length; b++)
          for (const side of ["actual", "reference"] as const) {
            const moved = list[a].texels.some((texel, index) => {
              const other = list[b].texels[index];
              return [0, 1, 2].some(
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

    // --- 5. the alphas the shaders write ---------------------------------
    // `BokehShader` forces alpha to 1 and `DepthLimitedBlurShader` divides a
    // weighted alpha sum whose every source alpha is 1, so both engines'
    // alphas are 1 at the object gates.
    for (const row of rows)
      for (const texel of row.texels.filter(
        (entry) => entry.name !== DOF_BACKGROUND_TEXEL.name,
      ))
        for (const side of ["actual", "reference"] as const)
          expect(texel[side][3], `${label(row, texel)} alpha (${side})`).toBe(
            1,
          );
  });
}
