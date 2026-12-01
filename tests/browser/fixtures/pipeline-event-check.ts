import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

declare global {
  interface Window {
    pipelineEvents(gpu: boolean): Promise<
      {
        actual: number[];
        reference: number[];
        trace: string[];
        referenceTrace: string[];
      }[]
    >;
  }
}

export function registerPipelineEventTest() {
  test("render graph before and after events match compiled r187 pipeline callbacks", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "pipeline-event-page.mjs",
      "[data-pipeline-events='ready']",
    );
    const rows = await page.evaluate(
      (gpu) => window.pipelineEvents(gpu),
      info.project.name === "webgpu",
    );
    expect(rows.map((row) => row.actual)).toEqual([
      [64, 128, 0, 255],
      [191, 64, 0, 255],
      [128, 255, 0, 255],
    ]);
    for (const row of rows) {
      expect(row.actual).toEqual(row.reference);
      expect(row.trace).toEqual(row.referenceTrace);
      expect(row.trace).toEqual([
        "before red",
        "before green",
        "after red",
        "after green",
      ]);
    }
  });
  test("shader draw callbacks match r187 event order, scope and per-object pixels", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "shader-draw-events-page.mjs",
      "[data-shader-draw-events='ready']",
    );
    const { actual, expected } = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            shaderDrawEventsProbe(gpu: boolean): Promise<{
              expected: { trace: (number | string)[][]; pixels: number[][] };
              actual: { trace: (number | string)[][]; pixels: number[][] };
            }>;
          }
        ).shaderDrawEventsProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(actual.trace).toEqual(expected.trace);
    expect(actual.trace).toHaveLength(60);
    expect(actual.trace.some((row) => row.includes("culled"))).toBe(false);
    expect(actual.pixels).toEqual(expected.pixels);
    expect(actual.pixels[0]).not.toEqual(actual.pixels[1]);
  });
  for (const [name, constructors] of [
    [
      "live object, renderer, material and metadata shader bindings match r187",
      false,
    ],
    [
      "live shader reference constructors, indexed elements and buffers match r187",
      true,
    ],
  ] as const)
    test(name, async ({ page }, info) => {
      await loadProbe(
        page,
        "shader-property-bindings-page.mjs",
        "[data-shader-properties='ready']",
      );
      const frames = await page.evaluate(
        ([gpu, checkConstructors]) =>
          (
            window as unknown as {
              shaderPropertyProbe(
                gpu: boolean,
                constructors: boolean,
              ): Promise<{ actual: number[]; expected: number[] }[]>;
            }
          ).shaderPropertyProbe(gpu, checkConstructors),
        [info.project.name === "webgpu", constructors] as const,
      );
      for (const frame of frames) {
        expect(frame.actual).toEqual(frame.expected);
        expect(frame.actual.slice(0, 4)).not.toEqual(
          frame.actual.slice(16, 20),
        );
      }
      expect(new Set(frames.map((f) => f.actual.join(","))).size).toBe(3);
    });
}
