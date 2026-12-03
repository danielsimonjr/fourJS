import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import {
  DOCUMENT_NAMES,
  expectedDielectricLit,
  expectedLit,
  expectedSample,
  WIDTH,
} from "./materialx-physical-sampled-expected.mjs";
import { GGX_DFG_LUT_HALVES } from "@fourjs/render";

/**
 * Compares physical (lit) MaterialX sampled arithmetic with r187 on whichever
 * Playwright project loads the probe, and with the independent CPU oracle in
 * `materialx-physical-sampled-expected.mjs`.
 *
 * A comparison can "pass" while comparing nothing (#1426 sampled an empty
 * framebuffer), so every row is held to four things:
 *
 * 1. **Non-constant.** The row's first texel differs from its last, so the row
 *    really samples a two-texel image rather than a flat colour.
 * 2. **Drawn on both sides.** Both fourJS and r187 reach away from the
 *    transparent-black clear at every texel.
 * 3. **CPU agreement.** Each channel is within a few binary16 units of the CPU
 *    value (four by default; two on lit texels that carry metalness, because a
 *    one-texel DFG shift can hide inside a four-unit window while measured
 *    fourJS–r187–CPU agreement stays within two).
 * 4. **Engine agreement.** fourJS and r187 are within two binary16 units of each
 *    other. They are independent implementations of one formula and are measured
 *    to drift by at most two units, so they are not required to be bit-equal.
 *
 * Two cross-row checks then pin the challenge cases the plan names: the exchanged
 * document must exchange both sampled products by exactly the ratio of its
 * scales, and the zero-metalness document must shade as a dielectric.
 */
export function registerMaterialxPhysicalSampledTest(): void {
  test("physical MaterialX sampled roughness and metalness match r187 and an independent lit calculation", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "materialx-physical-sampled-page.mjs",
      "[data-materialx-physical-sampled=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            materialxPhysicalSampledProbe(gpu: boolean): Promise<
              {
                family: string;
                document: string;
                kind: string;
                actual: number[];
                reference: number[];
              }[]
            >;
          }
        ).materialxPhysicalSampledProbe(gpu),
      info.project.name === "webgpu",
    );

    const families = ["gltf_pbr", "standard_surface", "open_pbr_surface"];
    expect(rows).toHaveLength(families.length * DOCUMENT_NAMES.length * 2);
    expect(
      new Set(rows.map((row) => `${row.family}/${row.document}/${row.kind}`))
        .size,
    ).toBe(rows.length);

    /** One binary16 unit at `magnitude` — the target's own resolution there. */
    const halfUnit = (magnitude: number) => {
      const scale =
        magnitude > 0
          ? 2 ** Math.floor(Math.log2(Math.abs(magnitude)))
          : 2 ** -14;
      return Math.max(2 ** -24, scale * 2 ** -10);
    };

    for (const row of rows) {
      const label = `${row.family} ${row.document} ${row.kind}`;
      expect(families, label).toContain(row.family);
      expect(DOCUMENT_NAMES, label).toContain(row.document);
      const expected =
        row.kind === "factors"
          ? [0, 1].flatMap((texel) => {
              const [roughness, metalness] = expectedSample(
                row.document,
                texel,
              );
              return [roughness, metalness, 0, 1];
            })
          : [0, 1].flatMap((texel) =>
              expectedLit(row.document, texel, GGX_DFG_LUT_HALVES),
            );
      expect(row.actual, label).toHaveLength(WIDTH * 4);
      expect(row.reference, label).toHaveLength(WIDTH * 4);
      expect(expected, label).toHaveLength(WIDTH * 4);

      // The first texel's sampled value differs from the second's, so a
      // constant image, an averaged sample, or one texel read twice is caught.
      expect(row.actual[0], `${label} samples both texels on fourJS`).not.toBe(
        row.actual[(WIDTH - 1) * 4],
      );
      expect(row.reference[0], `${label} samples both texels on r187`).not.toBe(
        row.reference[(WIDTH - 1) * 4],
      );

      // Every RGB channel must be clear of the transparent-black clear on both
      // sides, or the row compared an empty framebuffer.
      for (let texel = 0; texel < WIDTH; texel++) {
        const drawn = [0, 1, 2].map((c) => row.actual[texel * 4 + c]);
        const drawnReference = [0, 1, 2].map(
          (c) => row.reference[texel * 4 + c],
        );
        expect(
          Math.max(...drawn),
          `${label} texel ${String(texel)} drawn on fourJS`,
        ).toBeGreaterThan(1e-3);
        expect(
          Math.max(...drawnReference),
          `${label} texel ${String(texel)} drawn on r187`,
        ).toBeGreaterThan(1e-3);
      }

      for (let index = 0; index < expected.length; index++) {
        const texel = Math.floor(index / 4);
        const metal =
          row.kind === "lit"
            ? expectedSample(row.document, texel)[1]
            : 0;
        const cpuUnits = row.kind === "lit" && metal > 0 ? 2 : 4;
        const tolerance = halfUnit(expected[index] || 1) * cpuUnits;
        expect(
          Math.abs(row.actual[index] - expected[index]),
          `${label} channel ${String(index)} fourJS vs CPU (${String(row.actual[index])} vs ${String(expected[index])})`,
        ).toBeLessThanOrEqual(tolerance);
        expect(
          Math.abs(row.reference[index] - expected[index]),
          `${label} channel ${String(index)} r187 vs CPU (${String(row.reference[index])} vs ${String(expected[index])})`,
        ).toBeLessThanOrEqual(tolerance);
      }
      // fourJS and r187 are two independent implementations of the same
      // formula, so they may land on neighbouring binary16 texels. Two units of
      // the channel's own magnitude is the measured bound; anything wider would
      // let a swapped argument hide inside a dark fragment.
      for (let index = 0; index < expected.length; index++) {
        expect(
          Math.abs(row.actual[index] - row.reference[index]),
          `${label} channel ${String(index)} fourJS vs r187 (${String(row.actual[index])} vs ${String(row.reference[index])})`,
        ).toBeLessThanOrEqual(halfUnit(expected[index] || 1) * 2);
      }
    }

    /** The row for one family, document and kind. */
    const row = (family: string, document: string, kind: string) =>
      rows.find(
        (candidate) =>
          candidate.family === family &&
          candidate.document === document &&
          candidate.kind === kind,
      )!;

    for (const family of families) {
      // **The factor rows are the graphs' output, not the material's scalars.**
      // `base` and `factorSwap` author the same two graphs with the scales
      // exchanged, so every sampled product has to exchange by exactly the
      // ratio of those scales (0.75 / 0.5 for roughness, 0.5 / 0.75 for
      // metalness). A port that read the factors from the surface's scalar
      // inputs, or assigned them the wrong way round, cannot satisfy both
      // ratios at both texels.
      const base = row(family, "base", "factors");
      const swapped = row(family, "factorSwap", "factors");
      for (let texel = 0; texel < WIDTH; texel++) {
        // The rows are binary16-quantised, so the exchange is compared at that
        // resolution rather than with an exact decimal ratio.
        const roughness = base.actual[texel * 4] * (0.75 / 0.5);
        const metalness = base.actual[texel * 4 + 1] * (0.5 / 0.75);
        expect(
          Math.abs(roughness - swapped.actual[texel * 4]),
          `${family} texel ${String(texel)} exchanges the roughness scale (${String(roughness)} vs ${String(swapped.actual[texel * 4])})`,
        ).toBeLessThanOrEqual(halfUnit(roughness || 1) * 4);
        expect(
          Math.abs(metalness - swapped.actual[texel * 4 + 1]),
          `${family} texel ${String(texel)} exchanges the metalness scale (${String(metalness)} vs ${String(swapped.actual[texel * 4 + 1])})`,
        ).toBeLessThanOrEqual(halfUnit(metalness || 1) * 4);
      }
      // The exchanged scales must actually change both sampled factors: equal
      // rows would mean the graphs were reading a scalar factor, not the image.
      expect(
        base.actual[0],
        `${family} roughness scales differ between the two documents`,
      ).not.toBe(swapped.actual[0]);
      expect(
        base.actual[1],
        `${family} metalness scales differ between the two documents`,
      ).not.toBe(swapped.actual[1]);
      expect(
        base.actual[4],
        `${family} roughness scales differ at the second texel`,
      ).not.toBe(swapped.actual[4]);

      // **A metalness of zero stays dielectric.** The `dielectric` document
      // scales metalness by zero, so the surface keeps the dielectric Fresnel
      // and the whole diffuse lobe. Its lit colour must equal
      // `litColor(roughness, 0, halves)` at each sampled roughness (the same
      // closed form `expectedLit` uses on that document), and must differ from
      // the `base` row, which does have metal.
      const dielectric = row(family, "dielectric", "lit");
      for (let texel = 0; texel < WIDTH; texel++) {
        const expected = expectedDielectricLit(
          expectedSample("dielectric", texel)[0],
          GGX_DFG_LUT_HALVES,
        );
        for (let channel = 0; channel < 3; channel++) {
          const tolerance = halfUnit(expected[channel] || 1) * 4;
          expect(
            Math.abs(
              dielectric.actual[texel * 4 + channel] - expected[channel],
            ),
            `${family} dielectric texel ${String(texel)} channel ${String(channel)} fourJS`,
          ).toBeLessThanOrEqual(tolerance);
          expect(
            Math.abs(
              dielectric.reference[texel * 4 + channel] - expected[channel],
            ),
            `${family} dielectric texel ${String(texel)} channel ${String(channel)} r187`,
          ).toBeLessThanOrEqual(tolerance);
        }
      }
      const baseLit = row(family, "base", "lit");
      expect(
        baseLit.actual[0],
        `${family} zero metalness is not the metal row`,
      ).not.toBe(dielectric.actual[0]);
      expect(
        baseLit.actual[0],
        `${family} the metal row is brighter in its red channel`,
      ).toBeLessThan(dielectric.actual[0]);
    }
  });
}
