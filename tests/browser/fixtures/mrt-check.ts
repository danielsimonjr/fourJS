import { loadProbe } from "./cube-background-check.js";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { build } from "vite";

/** Checks independent attachment values in the selected browser backend. */
export function registerMrtTest(backend: "webgl" | "webgpu"): void {
  test("named shader outputs match all r187 attachments in one GPU pass", async ({
    page,
  }) => {
    await loadProbe(
      page,
      "shader-mrt-page.mjs",
      "[data-named-attachments='ready']",
    );
    const result = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            namedAttachmentProbe(
              gpu: boolean,
            ): Promise<{
              indexes: number[][];
              frames: {
                name: string;
                mode: string;
                delta: number;
                actual: number[];
                expected: number[];
              }[];
            }>;
          }
        ).namedAttachmentProbe(gpu),
      backend === "webgpu",
    );
    expect(result.indexes).toEqual([
      [0, 0],
      [1, 1],
      [2, 2],
      [-1, -1],
    ]);
    expect(result.frames).toHaveLength(36);
    for (const row of result.frames) {
      expect(new Set(row.actual).size).toBeGreaterThan(3);
      expect(row.actual, row.mode + " " + row.name + " " + row.delta).toEqual(
        row.expected,
      );
    }
  });
  test("selective attachment clears preserve depth, stencil and color like r187", async ({
    page,
  }) => {
    await loadProbe(
      page,
      "attachment-clear-page.mjs",
      "[data-attachment-clear='ready']",
    );
    const got = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            probeAttachmentClear(gpu: boolean): Promise<number[][]>;
          }
        ).probeAttachmentClear(gpu),
      backend === "webgpu",
    );
    const red = [255, 0, 0, 255],
      green = [0, 255, 0, 255],
      blue = [0, 0, 255, 255];
    const sequence = [red, green, blue, blue, green, red];
    expect(got).toEqual([...sequence, ...sequence]);
  });
  test("writes distinct rgba8 and floating attachments in one draw", async ({
    page,
  }) => {
    const output = await build({
      logLevel: "error",
      build: {
        write: false,
        target: "es2022",
        lib: {
          entry: fileURLToPath(new URL("mrt-page.ts", import.meta.url)),
          name: "mrt",
          formats: ["iife"],
        },
      },
    });
    const bundle = Array.isArray(output) ? output[0] : output;
    if (!("output" in bundle)) throw new Error("Missing MRT fixture.");
    await page.goto("http://localhost:4173/");
    await page.addScriptTag({ content: bundle.output[0].code });
    const [albedo, position, resized, meshAlbedo, meshPosition] =
      await page.evaluate((b) => window.probeMrt(b), backend);
    const multisampled = await page.evaluate(
      (b) => window.probeMrt(b, 4),
      backend,
    );
    expect(multisampled).toEqual([
      albedo,
      position,
      resized,
      meshAlbedo,
      meshPosition,
    ]);
    expect(albedo).toEqual([
      64, 64, 0, 255, 191, 64, 0, 255, 64, 191, 0, 255, 191, 191, 0, 255,
    ]);
    expect(position).toEqual([
      1, 1, -0.5, 0.5, 3, 1, -0.5, 0.5, 1, 3, -0.5, 0.5, 3, 3, -0.5, 0.5,
    ]);
    expect(resized).toEqual([2, 2, -0.5, 0.5]);
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 4; x++) {
        const offset = (y * 4 + x) * 4,
          inside = y >= 1 && y <= 2 && x >= 1 && x <= 2;
        expect(meshAlbedo.slice(offset, offset + 4)).toEqual(
          inside ? [x === 1 ? 64 : 191, 255, 0, 255] : [0, 0, 0, 0],
        );
        expect(meshPosition.slice(offset, offset + 4)).toEqual(
          inside ? [x === 1 ? 1 : 3, 4, -0.5, 0.5] : [0, 0, 0, 0],
        );
      }
    expect(
      await page.evaluate((b) => window.probeArrayUpdate(b), backend),
    ).toEqual([
      Array<number>(16).fill(117),
      Array<number>(16).fill(0),
      Array<number>(4).fill(117),
      Array<number>(4).fill(0),
    ]);
    for (const dimension of ["array", "srgb", "3d"] as const) {
      const result = await page.evaluate(([r, d]) => window.probeSlice(r, d), [
        backend,
        dimension,
      ] as const);
      const resolved = await page.evaluate(
        ([r, d]) => window.probeSlice(r, d, 4),
        [backend, dimension] as const,
      );
      expect(resolved).toEqual(result);
      const max = dimension === "3d" ? 1 : 255;
      const red = dimension === "array" ? 128 : dimension === "srgb" ? 188 : 2,
        blue = dimension === "3d" ? 3 : 255;
      const pixel = (channel: number, value: number) =>
        Array.from({ length: 4 }, (_, i) =>
          i === channel ? value : i === 3 ? max : 0,
        );
      expect(result.base).toEqual([
        ...Array<number>(32).fill(0),
        ...Array.from({ length: 8 }, () => pixel(0, red)).flat(),
      ]);
      expect(result.untouched).toEqual(Array<number>(64).fill(0));
      expect(result.retained).toEqual(result.base);
      expect(result.mip).toEqual([
        ...Array<number>(8).fill(0),
        ...pixel(2, blue),
        ...pixel(2, blue),
      ]);
      expect(result.copy).toEqual(result.mip);
    }
  });
}
