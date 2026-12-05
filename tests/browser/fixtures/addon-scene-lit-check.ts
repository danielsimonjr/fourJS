import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import { CLEAR, SIZE, sceneTexel } from "./addon-scene-inputs-expected.mjs";
import {
  LIGHT_VIEW,
  LIT_ENGINE_MEASURED,
  LIT_TEXELS,
  ROW_CLEAR,
  SUBSURFACE_MEASURED,
  SUBSURFACE_ROWS,
  SUBSURFACE_UNIFORMS,
  TOON_MEASURED,
  TOON_ROWS,
  halfUnit,
  litEngineTolerance,
  litExpected,
  sphereFrame,
  subsurfaceTerms,
  subsurfaceTolerance,
  toonTolerance,
} from "./addon-scene-lit-expected.mjs";

/** One lit texel as the page returns it: name, address, both engines. */
interface LitTexel {
  readonly name: string;
  readonly bx: number;
  readonly by: number;
  readonly actual: number[];
  readonly reference: number[];
}

/** One scheduled row: the uniform it moves and its drawn configuration. */
interface LitRow {
  readonly id: string;
  readonly module: "SubsurfaceScatteringShader" | "ToonShader";
  readonly uniform: string;
  readonly values: readonly unknown[];
  readonly settings: Readonly<Record<string, unknown>>;
  readonly texels: LitTexel[];
}

interface ProbeResult {
  readonly gpu: boolean;
  readonly subsurface: { readonly rows: LitRow[] };
  readonly toon: { readonly rows: LitRow[] };
}

type Side = "actual" | "reference";
const SIDES: readonly Side[] = ["actual", "reference"];

const label = (row: LitRow, texel: LitTexel) =>
  `${row.id} (${row.module}.${row.uniform}) texel ${texel.name} ${String(texel.bx)},${String(texel.by)}`;

/** The subsurface rows' bound; the toon rows' is the parallel function. */
const rowBound = (row: LitRow, value: number): number =>
  row.module === "SubsurfaceScatteringShader"
    ? subsurfaceTolerance(value)
    : toonTolerance(value);

/**
 * The `SubsurfaceScatteringShader` and `ToonShader` comparison (#1409e-7): two
 * `thicknessPower` rows and two `uDirLightPos` rows on the shared 32×32
 * harness sphere, on whichever Playwright project loads the page, against r187
 * and against the renderer-free CPU ports in `addon-scene-lit-expected.mjs`.
 *
 * Every row draws only the harness sphere into a half-float target cleared to
 * the harness clear colour. For every row and texel the check asserts:
 *
 * 1. each engine's pixel matches the CPU port (the measured term plus four
 *    half-float write units) — the port evaluates the tessellation plane
 *    point the engines interpolate; {@link SUBSURFACE_MEASURED} budgets only
 *    the float32/half-float pipeline, not the smaller analytic-radial gap
 *    documented as {@link SPHERE_PLANE_ANALYTIC_FRAGMENT_MAX} in the oracle;
 * 2. fourJS equals r187 inside the measured engine term plus one half-float
 *    write unit — fourJS's lighting graph reads the interpolated normal
 *    without a fragment-stage renormalization and r187's `normalize(vNormal)`
 *    renormalizes, which is the physics the measured term carries;
 * 3. sphere texels are off the clear colour and finite on both engines, the
 *    background pin is the clear colour exactly on both, and no row is
 *    constant across its sphere texels;
 * 4. each uniform pair actually moves the picture, and the schedule's own
 *    claims hold: every sphere texel sees a live scattering lobe and at least
 *    one sampled texel per module pair carries the Phong diffuse / band-one
 *    threshold flip the rows were chosen for.
 */
export function registerAddonSceneLitTest(): void {
  test("SubsurfaceScatteringShader and ToonShader match r187 per uniform on the shared scene inputs", async ({
    page,
  }, info) => {
    test.slow();
    await loadProbe(
      page,
      "addon-scene-lit-page.mjs",
      "[data-addon-scene-lit='ready']",
    );
    const result = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            addonSceneLitProbe(gpu: boolean): Promise<ProbeResult>;
          }
        ).addonSceneLitProbe(gpu),
      info.project.name === "webgpu",
    );

    // --- structure -------------------------------------------------------
    const groups = [
      {
        name: "subsurface",
        rows: result.subsurface.rows,
        schedule: SUBSURFACE_ROWS,
      },
      { name: "toon", rows: result.toon.rows, schedule: TOON_ROWS },
    ] as const;
    for (const group of groups)
      expect(
        group.rows.map((row) => row.id),
        `the ${group.name} row set is the schedule`,
      ).toEqual(group.schedule.map((row) => row.id));

    const pairs = new Map<string, LitRow[]>();
    for (const group of groups)
      for (const [index, row] of group.rows.entries()) {
        const scheduled = group.schedule[index];
        if (!scheduled) throw new Error(`no schedule row ${String(index)}`);
        expect(row.module, `${row.id} module`).toBe(scheduled.module);
        expect(row.uniform, `${row.id} uniform`).toBe(scheduled.uniform);
        expect(
          row.settings,
          `${row.id} draws its scheduled configuration`,
        ).toEqual(scheduled.settings);
        expect(
          row.texels.map((texel) => [texel.name, texel.bx, texel.by]),
          `${row.id} samples its scheduled texels`,
        ).toEqual(scheduled.texels.map(({ name, bx, by }) => [name, bx, by]));
        const key = `${row.module}.${row.uniform}`;
        const list = pairs.get(key) ?? [];
        list.push(row);
        pairs.set(key, list);
      }
    expect(
      [...pairs.keys()].sort(),
      "thicknessPower and uDirLightPos each have a row pair",
    ).toEqual([
      "SubsurfaceScatteringShader.thicknessPower",
      "ToonShader.uDirLightPos",
    ]);
    for (const list of pairs.values())
      expect(list.length, "each pair has two rows").toBe(2);

    // --- the schedule's texels are what the oracle says they are ---------
    for (const texel of LIT_TEXELS) {
      const kind = sceneTexel(texel.bx, texel.by).kind;
      if (texel.name === "background")
        expect(kind, "the background pin is background").toBe("background");
      else
        expect(
          kind,
          `${texel.name} is a sphere-interior texel of the harness oracle`,
        ).toBe("sphere");
    }

    // --- the schedule's claims hold on the oracle's own numbers ----------
    const frames = new Map(
      LIT_TEXELS.filter((texel) => texel.name !== "background").map((texel) => [
        texel.name,
        sphereFrame(texel.bx, texel.by),
      ]),
    );
    for (const frame of frames.values())
      expect(frame, "every sphere texel is on the sphere").not.toBeNull();
    const lightTerms = [...frames.values()].map((frame) =>
      subsurfaceTerms(frame!, {
        ...SUBSURFACE_UNIFORMS,
        thicknessPower: 2,
        lightDirection: LIGHT_VIEW,
      }),
    );
    for (const terms of lightTerms)
      expect(
        terms.scatteringInput,
        "every sampled texel sees a live scattering lobe",
      ).toBeGreaterThan(0.3);
    expect(
      Math.max(...lightTerms.map((terms) => terms.dotNL)),
      "the schedule's light actually lights a sampled texel",
    ).toBeGreaterThan(0.03);

    // --- 1-3. every row against the CPU port, the other engine and itself --
    const worstPort: Record<string, { delta: number; where: string }> = {
      SubsurfaceScatteringShader: { delta: 0, where: "" },
      ToonShader: { delta: 0, where: "" },
    };
    let worstEngine = { delta: 0, where: "" };
    for (const group of groups)
      for (const row of group.rows)
        for (const texel of row.texels) {
          const prediction = litExpected(row, texel.bx, texel.by);
          if (prediction === null) {
            // (0) the background pin: nothing but the sphere writes the lit
            //     target, so the pin is the clear colour on both engines, to
            //     one half-float write unit of each cleared channel.
            for (const side of SIDES)
              for (let channel = 0; channel < 4; channel++)
                expect(
                  Math.abs(texel[side][channel] - ROW_CLEAR[channel]),
                  `${label(row, texel)} ${side} background stays the clear colour (channel ${String(channel)})`,
                ).toBeLessThanOrEqual(halfUnit(ROW_CLEAR[channel]));
            continue;
          }
          for (const side of SIDES) {
            for (let channel = 0; channel < 4; channel++) {
              const delta = Math.abs(
                texel[side][channel] - prediction[channel],
              );
              if (channel < 3 && delta > worstPort[row.module].delta)
                worstPort[row.module] = {
                  delta,
                  where: `${label(row, texel)} channel ${String(channel)} (${side})`,
                };
              expect(
                delta,
                `${label(row, texel)} channel ${String(channel)} vs ${side} CPU port`,
              ).toBeLessThanOrEqual(rowBound(row, prediction[channel]));
              expect(
                Number.isFinite(texel[side][channel]),
                `${label(row, texel)} ${side} channel ${String(channel)} is finite`,
              ).toBe(true);
            }
            expect(texel[side][3], `${label(row, texel)} ${side} alpha`).toBe(
              1,
            );
          }
          for (let channel = 0; channel < 4; channel++) {
            const gap = Math.abs(
              texel.actual[channel] - texel.reference[channel],
            );
            if (channel < 3 && gap > worstEngine.delta)
              worstEngine = {
                delta: gap,
                where: `${label(row, texel)} channel ${String(channel)}`,
              };
            expect(
              gap,
              `${label(row, texel)} channel ${String(channel)} fourJS vs r187`,
            ).toBeLessThanOrEqual(litEngineTolerance(texel.reference[channel]));
          }
          if (texel.name !== "background")
            for (const side of SIDES)
              expect(
                texel[side].slice(0, 3),
                `${label(row, texel)} ${side} is off the clear colour`,
              ).not.toEqual([ROW_CLEAR[0], ROW_CLEAR[1], ROW_CLEAR[2]]);
        }

    // (3b) no row is constant across its sphere texels on either engine.
    for (const group of groups)
      for (const row of group.rows)
        for (const side of SIDES)
          expect(
            new Set(
              row.texels
                .filter((texel) => texel.name !== "background")
                .map((texel) => texel[side].slice(0, 3).join(",")),
            ).size,
            `${row.id} varies across its sphere texels (${side})`,
          ).toBeGreaterThan(1);

    console.log(
      `worst lit CPU-port delta (subsurface) ${worstPort.SubsurfaceScatteringShader.delta.toExponential(3)} at ${worstPort.SubsurfaceScatteringShader.where}`,
    );
    console.log(
      `worst lit CPU-port delta (toon) ${worstPort.ToonShader.delta.toExponential(3)} at ${worstPort.ToonShader.where}`,
    );
    console.log(
      `worst lit engine delta ${worstEngine.delta.toExponential(3)} at ${worstEngine.where}`,
    );

    // --- 4. each uniform pair actually moves the picture -----------------
    const PAIR_MOVEMENT = 0.05;
    for (const list of pairs.values())
      for (const side of SIDES) {
        const moved = list[0].texels.some((texel, index) =>
          [0, 1, 2].some(
            (channel) =>
              Math.abs(
                texel[side][channel] -
                  (list[1]?.texels[index]?.[side][channel] ?? 0),
              ) > PAIR_MOVEMENT,
          ),
        );
        expect(
          moved,
          `${list[0].module}.${list[0].uniform} pair moves a channel (${side})`,
        ).toBe(true);
      }

    // --- 5. the measured terms the rows carry are measurements ----------
    expect(
      worstPort.SubsurfaceScatteringShader.delta,
      "the subsurface rows match the port within the documented measurement",
    ).toBeLessThanOrEqual(SUBSURFACE_MEASURED);
    expect(
      worstPort.ToonShader.delta,
      "the toon rows match the port within the documented measurement",
    ).toBeLessThanOrEqual(TOON_MEASURED);
    expect(
      worstEngine.delta,
      "the engines agree within the documented engine measurement",
    ).toBeLessThanOrEqual(LIT_ENGINE_MEASURED);

    // --- 6. the harness limits the oracle's own claims ------------------
    expect(SIZE, "the harness target is 32x32").toBe(32);
    expect(CLEAR, "the clear colour is the harness's").toEqual([
      0.05, 0.05, 0.2, 1,
    ]);
    // The lit frame's basis is the harness's: at the proven sphere gate the
    // plane-point frame normal agrees with the harness oracle's packed view
    // normal unpacked. The tessellation plane point trails the analytic ray
    // point by the sagitta window (~1e-4 in the normal), so the pin sits at
    // 1e-3 — a structural basis check, not the value comparison.
    const gate = sphereFrame(23, 14)!;
    const packed = sceneTexel(23, 14).normal;
    for (let channel = 0; channel < 3; channel++)
      expect(
        Math.abs(gate.normal[channel] - (2 * packed[channel] - 1)),
        `the lit frame normal agrees with the harness oracle at the sphere gate (channel ${String(channel)})`,
      ).toBeLessThan(1e-3);
  });
}
