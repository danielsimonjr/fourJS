import { expect, test } from "@playwright/test";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { loadProbe } from "./cube-background-check.js";

const r187 = recorded(import.meta.url);
interface LookupImages {
  area: string;
  search: string;
}
interface Row {
  threshold: number;
  nonzero: number;
  edgeError: number;
  weightError: number;
  blendError: number;
  samples: {
    x: number;
    y: number;
    oracle: number[];
    native: number[];
    reference: number[];
  }[];
}
export function registerSceneSmaa() {
  test("SMAAShader scene edges, lookup weights and neighborhood blending", async ({
    page,
  }, info) => {
    // The lookup textures that r187 SMAAPass.js embeds, as PNG data URLs.
    const images = r187<LookupImages>("SMAAPass lookup images");
    await loadProbe(page, "addon-scene-smaa-page.mjs", "[data-smaa-scene]");
    const results = await page.evaluate(
      (options) =>
        (
          window as unknown as {
            smaaScene(options: {
              gpu: boolean;
              images: LookupImages;
            }): Promise<Row[]>;
          }
        ).smaaScene(options),
      { images, gpu: info.project.name === "webgpu" },
    );
    expect(results.map((row) => row.threshold)).toEqual([0.1, 0.98]);
    expect(results.map((row) => row.nonzero)).toEqual([64, 6]);
    expect(results.map((row) => row.samples.length)).toEqual([33, 1]);
    for (const row of results) {
      expect(row.edgeError).toBe(0);
      // Weights are stored as half floats in fourJS and RGBA8 in r187.
      expect(row.weightError).toBeLessThanOrEqual(0.51);
      expect(row.blendError).toBeLessThanOrEqual(1);
      for (const { x, y, oracle, native, reference } of row.samples) {
        for (const [channel, value] of oracle.entries()) {
          const label = [row.threshold, x, y, channel].join(",");
          expect(Math.abs(native[channel] - value), label).toBeLessThanOrEqual(
            0.032,
          );
          expect(
            Math.abs(reference[channel] - value),
            label,
          ).toBeLessThanOrEqual(0.51);
        }
      }
    }
    const sample = results[0].samples.find(({ x, y }) => x === 16 && y === 16);
    expect(sample?.oracle[0]).toBeCloseTo(22.00515, 4);
    expect(results).toHaveLength(2);
  });
}
