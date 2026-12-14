import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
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
    const source = readFileSync(
      new URL(
        "../../../node_modules/three/examples/jsm/postprocessing/SMAAPass.js",
        import.meta.url,
      ),
      "utf8",
    );
    await loadProbe(page, "addon-scene-smaa-page.mjs", "[data-smaa-scene]");
    const results = await page.evaluate(
      (options) =>
        (
          window as unknown as {
            smaaScene(options: {
              gpu: boolean;
              source: string;
            }): Promise<Row[]>;
          }
        ).smaaScene(options),
      { source, gpu: info.project.name === "webgpu" },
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
