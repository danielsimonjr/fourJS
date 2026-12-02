import { readFileSync } from "node:fs";
import * as THREE from "three";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { mix, uniform, vec3 } from "three/tsl";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { build } from "vite";
import { loadProbe } from "./cube-background-check.js";

export function registerTextureUploadTest(): void {
  test("MaterialX frame, time, height and transfer match r187 and analytic values", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "materialx-time-conversion-page.mjs",
      "[data-materialx-time-conversion='ready']",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            materialXTimeConversionProbe(
              gpu: boolean,
            ): Promise<{ name: string; max: number }[]>;
          }
        ).materialXTimeConversionProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(28);
    expect(rows.filter((row) => !(row.max < 0.002))).toEqual([]);
  });

  test("MaterialX numeric and selection nodes match r187 and independent numeric results", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "materialx-hsv-page.mjs",
      "[data-materialx-hsv='ready']",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            materialXHsvProbe(
              g: boolean,
              mode: string,
            ): Promise<{ name: string; difference: number }[]>;
          }
        ).materialXHsvProbe(gpu, "numeric"),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(51);
    for (const row of rows)
      expect(row.difference, JSON.stringify(row)).toBeLessThan(0.006);
  });

  test("MaterialX coordinate ramps and placement match r187 and analytic pixels", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "materialx-ramps-page.mjs",
      "[data-materialx-ramps='ready']",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            rampProbe(gpu: boolean): Promise<{ max: number }[]>;
          }
        ).rampProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(9);
    expect(rows.filter((row) => !(row.max < 0.002))).toEqual([]);
  });
  test("MaterialX rotations and signed arithmetic match r187 and independent values", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "materialx-hsv-page.mjs",
      "[data-materialx-hsv='ready']",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            materialXHsvProbe(
              gpu: boolean,
              mode: "transform",
            ): Promise<{ difference: number }[]>;
          }
        ).materialXHsvProbe(gpu, "transform"),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(21);
    expect(rows.filter((row) => !(row.difference < 0.002))).toEqual([]);
  });
  test("MaterialX arithmetic and omitted operands match r187 TSL", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "materialx-hsv-page.mjs",
      "[data-materialx-hsv='ready']",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            materialXHsvProbe(
              gpu: boolean,
              arithmetic: boolean,
            ): Promise<{ difference: number }[]>;
          }
        ).materialXHsvProbe(gpu, true),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(6);
    expect(rows.filter((row) => row.difference !== 0)).toEqual([]);
  });
  test("MaterialX live HSV conversions match r187 and independent hexagon interpolation", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "materialx-hsv-page.mjs",
      "[data-materialx-hsv='ready']",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            materialXHsvProbe(g: boolean): Promise<{ difference: number }[]>;
          }
        ).materialXHsvProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(23);
    expect(rows.filter((row) => !(row.difference < 0.001))).toEqual([]);
  });
  test("shapeCircle matches r187 and independent hard, derivative and resolved coverage edges", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "shader-circle-page.mjs",
      "[data-shader-circle=ready]",
    );
    const { supportsFour, rows } = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            circleProbe(gpu: boolean): Promise<{
              supportsFour: boolean;
              rows: {
                samples: number;
                coverage: boolean;
                applyMask: boolean;
                coord: number[];
                oracleError: number;
                pairError: number;
                partial: number;
                covered: number;
              }[];
            }>;
          }
        ).circleProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(supportsFour ? 14 : 8);
    for (const row of rows) {
      expect(row.pairError, JSON.stringify(row)).toBe(0);
      expect(row.oracleError, JSON.stringify(row)).toBe(0);
      expect(row.covered).toBeGreaterThan(200);
      if (row.coverage && row.samples > 1)
        expect(row.partial).toBeGreaterThan(8);
      else expect(row.partial).toBe(0);
    }
  });
  test("TSL scalar, vector, matrix constructors and conversion helpers match r187 pixels", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "shader-constructors-page.mjs",
      "[data-shader-constructors='ready']",
    );
    const { rows, defined } = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            shaderConstructorsProbe(gpu: boolean): Promise<{
              rows: { name: string; max: number; cpu: number }[];
              defined: { ref: boolean; native: boolean; expected: boolean }[];
            }>;
          }
        ).shaderConstructorsProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(23);
    const names = rows.map((row) => row.name);
    expect(new Set(names).size).toBe(23);
    for (const row of rows) {
      expect(row.max, JSON.stringify(row)).toBeLessThan(0.002);
      expect(row.cpu, JSON.stringify(row)).toBeLessThan(0.002);
    }
    expect(defined).toHaveLength(4);
    for (const row of defined) {
      expect(row.native, JSON.stringify(row)).toBe(row.expected);
      expect(row.ref, JSON.stringify(row)).toBe(row.expected);
    }
  });

  test("procedural checker at default, signed and boundary UVs matches r187 and integer parity", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "shader-checker-page.mjs",
      "[data-shader-checker='ready']",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            checkerProbe(
              gpu: boolean,
            ): Promise<{ nativeErrors: number; referenceErrors: number }[]>;
          }
        ).checkerProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(7);
    expect(
      rows.filter((row) => row.nativeErrors || row.referenceErrors),
    ).toEqual([]);
  });
  test("batched positions, frames, colors and indirect IDs match r187", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "shader-batch-page.mjs",
      "[data-shader-batch='ready']",
    );
    const gpu = info.project.name === "webgpu";
    for (const fallback of gpu ? [false] : [false, true]) {
      const rows = await page.evaluate(
        ([gpu, omit]) =>
          (
            window as unknown as {
              shaderBatchProbe(
                gpu: boolean,
                omit: boolean,
              ): Promise<
                { channel: number; maxError: number; marked: number }[]
              >;
            }
          ).shaderBatchProbe(gpu, omit),
        [gpu, fallback] as const,
      );
      expect(rows).toHaveLength(40);
      expect(rows.filter((r) => r.maxError > 0)).toEqual([]);
      expect(rows.every((r) => r.marked > 0 && r.marked < 768)).toBe(true);
    }
  });
  test("mesh indices match r187 across indexed, nonindexed, instanced and sliced draws", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "shader-mesh-index-page.mjs",
      "[data-mesh-index='ready']",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            meshIndexProbe(gpu: boolean): Promise<
              {
                indexed: boolean;
                count: number;
                start: number;
                actual: number[];
                expected: number[];
              }[]
            >;
          }
        ).meshIndexProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(8);
    for (const row of rows) {
      expect(row.actual, [row.indexed, row.count, row.start].join(" ")).toEqual(
        row.expected,
      );
      const covered = row.actual.filter((v, i) => i % 4 === 2 && v !== 0);
      if (row.count === 0) expect(covered).toHaveLength(0);
      else expect(new Set(covered).size).toBe(row.count);
    }
  });
  test("per-instance point widths match r187 point sprites in both camera projections", async ({
    page,
  }, info) => {
    await loadProbe(page, "point-width-page.mjs", "[data-point-width='ready']");
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            particleWidthProbe(g: boolean): Promise<
              {
                scale: number;
                marked: number;
                mismatches: number;
                first: unknown;
              }[]
            >;
          }
        ).particleWidthProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(6);
    for (const row of rows) {
      expect(row.mismatches, JSON.stringify(row)).toBe(0);
      expect(row.marked, JSON.stringify(row)).toBe(56 * row.scale ** 2);
    }
  });
  test("point primitive and sized sprite UVs match r187 WebGL point nodes", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "shader-point-uv-page.mjs",
      "[data-point-uv='ready']",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            pointUVProbe(gpu: boolean): Promise<
              {
                size: number;
                primitive: boolean;
                marked: number;
                maxError: number;
                worst: unknown;
              }[]
            >;
          }
        ).pointUVProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(10);
    // Quad interpolation and the GL point rasterizer can round half-byte colors in opposite directions.
    expect(
      rows.filter((row) => row.maxError > (row.primitive ? 0 : 1)),
    ).toEqual([]);
    for (const row of rows) expect(row.marked).toBe(3 * row.size * row.size);
  });
  test("shader clipping, clip distances and fragment builtins match r187", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "shader-clip-distances-page.mjs",
      "[data-shader-clip='ready']",
    );
    const gpu = info.project.name === "webgpu";
    for (const omit of gpu ? [false, true] : [false]) {
      const result = await page.evaluate(
        async ([isGPU, fallback]) =>
          (
            window as unknown as {
              shaderClipProbe(
                gpu: boolean,
                omit: boolean,
              ): Promise<{
                features: {
                  available: boolean;
                  enabled: boolean;
                  hardware: boolean;
                  fallback: boolean;
                };
                rows: {
                  mode: string;
                  name: string;
                  phase: number;
                  visible: number;
                  edges: number;
                  maxError: number;
                  mismatch: unknown;
                }[];
              }>;
            }
          ).shaderClipProbe(isGPU, fallback),
        [gpu, omit] as const,
      );
      expect(result.rows).toHaveLength(40);
      expect(result.rows.filter((row) => row.maxError > 0)).toEqual([]);
      expect(
        result.rows
          .filter((row) => row.name !== "empty")
          .every((row) => row.visible > 0 && row.visible < 288),
      ).toBe(true);
      expect(
        result.rows.some((row) => row.mode === "alpha" && row.edges > 0),
      ).toBe(true);
      if (gpu) {
        expect(result.features.enabled).toBe(
          result.features.available && !omit,
        );
        expect(result.features.hardware).toBe(result.features.enabled);
        expect(result.features.fallback).toBe(!result.features.enabled);
      }
    }
  });
  test("indexed uniform arrays match r187 across two uploads and all scalar, vector, color and square matrix shapes", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "uniform-array-page.mjs",
      "[data-uniform-array='ready']",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            uniformArrayProbe(gpu: boolean): Promise<
              {
                type: string;
                phase: number;
                actual: number[];
                expected: number[];
              }[]
            >;
          }
        ).uniformArrayProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(32);
    for (const { type, phase, actual, expected } of rows)
      expect(actual, type + " phase " + phase).toEqual(expected);
    const first = rows.find((row) => row.type === "uint" && row.phase === 0);
    expect(first?.actual).toEqual([
      255, 255, 255, 255, 19, 208, 186, 127, 1, 0, 0, 1, 1, 0, 0, 128,
    ]);
  });
  test("typed shader records and indexed record arrays match r187", async ({
    page,
  }, info) => {
    const gpu = info.project.name === "webgpu";
    await loadProbe(
      page,
      "uniform-array-page.mjs",
      "[data-uniform-array='ready']",
    );
    const result = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            uniformArrayProbe(
              gpu: boolean,
              structs: true,
            ): Promise<{
              frames: {
                explicit: boolean;
                shift: number;
                actual: number[];
                expected: number[];
              }[];
              packed: {
                actual: number[];
                expected: number[];
                stride: number;
                referenceStride: number;
              } | null;
            }>;
          }
        ).uniformArrayProbe(gpu, true),
      gpu,
    );
    expect(result.frames).toHaveLength(6);
    for (const frame of result.frames) {
      expect(new Set(frame.actual).size).toBeGreaterThan(5);
      expect(
        frame.actual,
        JSON.stringify([frame.explicit, frame.shift]),
      ).toEqual(frame.expected);
    }
    if (gpu) {
      expect(result.packed?.stride).toBe(96);
      expect(result.packed?.referenceStride).toBe(96);
      expect(result.packed?.actual).toHaveLength(72);
      expect(result.packed?.actual).toEqual(result.packed?.expected);
    }
  });
  test("HTML mesh texture and interactive controls match r187", async ({
    page,
  }, info) => {
    await loadProbe(page, "html-mesh-page.mjs", "[data-html-mesh='ready']");
    const result = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            compareHTMLMesh(gpu: boolean): Promise<unknown>;
          }
        ).compareHTMLMesh(gpu),
      info.project.name === "webgpu",
    );
    expect(result).toEqual({ range: "75", texel: true });
  });
  test("independent Three roughness and metalness maps preserve live channels, factors and per-map UVs", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "independent-factor-maps-page.mjs",
      "[data-independent-factors='ready']",
    );
    const frames = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            independentFactorMaps(gpu: boolean): Promise<
              {
                mode: string;
                revision: number;
                native: number[];
                lit: number[];
                controlLit: number[];
                original: number[];
                expected: number[];
              }[]
            >;
          }
        ).independentFactorMaps(gpu),
      info.project.name === "webgpu",
    );
    expect(frames).toHaveLength(6);
    for (const f of frames) {
      expect(f.native, f.mode + " native " + f.revision).toEqual(f.expected);
      expect(f.original, f.mode + " r187 " + f.revision).toEqual(f.expected);
      expect(f.lit, f.mode + " physical " + f.revision).toEqual(f.controlLit);
      expect(f.lit[0]).toBeGreaterThan(0);
    }
    expect(frames[0].lit).not.toEqual(frames[1].lit);
  });
  test("renders a packaged MaterialX image and compares vector graphs with r187", async ({
    page,
  }, info) => {
    const bytes = Array.from(
      readFileSync(
        new URL(
          "../../../packages/assets/tests/fixtures/materialx-archive/swatch.mtlx.zip",
          import.meta.url,
        ),
      ),
    );
    await loadProbe(
      page,
      "materialx-archive-page.ts",
      "[data-materialx-archive='ready']",
    );
    const result = await page.evaluate(
      ([gpu, data]) => window.materialXArchiveProbe(gpu, data),
      [info.project.name === "webgpu", bytes] as const,
    );
    expect(result.materials).toEqual(["swatch"]);
    for (const [source, values] of Object.entries(result.packed)) {
      expect(values, source).toEqual([32, 144, 0, 255, 96, 24, 0, 255]);
    }
    for (const [engine, pixels] of Object.entries(result.separate))
      expect(pixels, engine).toEqual([24, 144, 0, 255, 76, 24, 0, 255]);
    const analytic = [13, 29, 30, 255, 98, 73, 0, 255];
    for (const [engine, values] of Object.entries(result.sampled)) {
      expect(values, engine).toHaveLength(analytic.length);
      values.forEach((v, i) =>
        expect(
          Math.abs(v - analytic[i]),
          `${engine}[${i}] in [${values.join(", ")}]`,
        ).toBeLessThanOrEqual(1),
      );
    }
    const rows = await page.evaluate(
      (gpu) => window.materialXVectorProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(rows.map((row) => row.kind)).toEqual([
      "magnitude",
      "distance",
      "dotproduct",
      "normalize",
      "crossproduct",
      "mix",
      "combine3",
      "combine3",
      "combine3",
      "extract",
      "rgbtohsv",
      "hsvtorgb",
      "add",
      "multiply",
      "divide",
      "add",
      "multiply",
      "divide",
      "rotate3d",
      "extract",
      "subtract",
      "modulo",
      "power",
      "invert",
    ]);
    expect(rows.map((row) => row.actual[0])).toEqual([
      140, 128, 194, 142, 75, 189, 217, 140, 204, 166, 234, 128, 64, 64, 64,
      128, 32, 128, 204, 64, 64, 64, 64, 191,
    ]);
    expect(rows[5].actual).toEqual([189, 117, 189, 255]);
    expect(rows.slice(6, 9).map((row) => row.actual)).toEqual([
      [217, 38, 115, 255],
      [140, 64, 140, 255],
      [204, 51, 102, 255],
    ]);
    for (const row of rows) {
      expect(row.expected).toHaveLength(4);
      row.expected.forEach((value, i) =>
        expect(Math.abs(value - row.actual[i]), row.kind).toBeLessThanOrEqual(
          1,
        ),
      );
    }
    const expected = [224, 32, 16, 255, 8, 72, 240, 255].map((v, i) => {
      if (i % 4 === 3) return 255;
      const c = v / 255;
      return Math.round(
        255 * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4),
      );
    });
    result.pixels.forEach((value, i) =>
      expect(Math.abs(value - expected[i])).toBeLessThanOrEqual(1),
    );
  });
  test("matches seeded r187 pedestrian outfits and close faces", async ({
    page,
  }, info) => {
    await loadProbe(page, "city-prop-page.ts", "[data-city-prop='ready']");
    const rows = await page.evaluate(
      (gpu) => window.cityPropProbe(gpu, true),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(8);
    for (const row of rows) {
      expect(row.pixels, row.role).toBeGreaterThan(120);
      expect(row.shades, row.role).toBeGreaterThan(5);
      expect(row.mean, JSON.stringify(row)).toBeLessThan(
        row.role.endsWith("head") ? 7 : 5,
      );
    }
  });
  test("matches six r187 street furniture surfaces", async ({ page }, info) => {
    await loadProbe(page, "city-prop-page.ts", "[data-city-prop='ready']");
    const rows = await page.evaluate(
      (gpu) => window.cityPropProbe(gpu),
      info.project.name === "webgpu",
    );
    for (const row of rows) {
      expect(row.pixels, row.role).toBeGreaterThan(50);
      expect(row.mean, JSON.stringify(row)).toBeLessThan(9);
      expect(row.shades, JSON.stringify(row)).toBeGreaterThan(1);
      if (row.role === "signals") {
        expect(row.refEmissive).toBeGreaterThan(10);
        expect(Math.abs(row.emissive - row.refEmissive)).toBeLessThanOrEqual(4);
      }
    }
  });
  test("renders scored concrete and granite street paving against r187", async ({
    page,
  }, info) => {
    await loadProbe(page, "city-paving-page.ts", "[data-city-paving='ready']");
    const rows = await page.evaluate(
      (gpu) => window.cityPavingProbe(gpu),
      info.project.name === "webgpu",
    );
    for (const row of rows) {
      expect(row.covered).toBeGreaterThan(100);
      expect(row.shades).toBeGreaterThan(8);
      expect(row.error).toBeLessThan(8);
    }
  });
  test("compares native city car paint, glass and lamps with r187", async ({
    page,
  }, info) => {
    test.setTimeout(90000);
    await loadProbe(page, "city-car-page.ts", "[data-city-car='ready']");
    const rows = await page.evaluate(
      (gpu) => window.cityCarProbe(gpu),
      info.project.name === "webgpu",
    );
    for (const row of rows) {
      expect(row.shape / row.pixels, JSON.stringify(row)).toBeLessThan(0.005);
      expect(row.pixels).toBeGreaterThan(600);
      expect(row.error, JSON.stringify(row)).toBeLessThan(10);
      if (!row.lit) {
        expect(row.expectedBright).toBeGreaterThan(100);
        expect(row.overlap, JSON.stringify(row)).toBeGreaterThan(
          0.7 * row.expectedBright,
        );
        expect(row.overlap, JSON.stringify(row)).toBeGreaterThan(
          0.7 * row.bright,
        );
      }
    }
  });
  test("r187 distance displacement matches silhouette and radial depth under live scale and bias", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "distance-material-page.mjs",
      "[data-distance-material=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            distanceMaterialProbe(
              gpu: boolean,
              displaced: boolean,
            ): Promise<number[][][]>;
          }
        ).distanceMaterialProbe(gpu, true),
      info.project.name === "webgpu",
    );
    for (const [native, ref] of rows)
      for (let i = 0; i < ref.length; i++)
        expect(
          Math.abs(native[i] - ref[i]),
          JSON.stringify(rows),
        ).toBeLessThanOrEqual(1);
    expect(rows[0][0]).not.toEqual(rows[1][0]);
    expect(rows[1][0]).not.toEqual(rows[2][0]);
    expect(
      rows[1][0].filter((v, i) => i % 4 === 2 && v === 255).length,
    ).toBeGreaterThan(0);
  });
  test("radial distance material matches r187 across moving references, mesh transforms and alpha masks", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "distance-material-page.mjs",
      "[data-distance-material=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            distanceMaterialProbe(gpu: boolean): Promise<number[][][]>;
          }
        ).distanceMaterialProbe(gpu),
      info.project.name === "webgpu",
    );
    for (const [native, ref] of rows)
      for (let i = 0; i < ref.length; i++)
        expect(
          Math.abs(native[i] - ref[i]),
          JSON.stringify(rows),
        ).toBeLessThanOrEqual(1);
    expect(rows[0][0].slice(0, 8)).toEqual([0, 0, 255, 255, 0, 0, 0, 255]);
    expect(rows[1][0][8]).toBeGreaterThan(rows[2][0][8] + 70);
    expect(rows[3][0].slice(8)).toEqual([255, 0, 0, 255]);
  });
  test("Lambert and Phong node lighting and live expressions match r187", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "classic-node-material-page.mjs",
      "[data-classic-node=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            classicNodeProbe(g: boolean): Promise<number[][][]>;
          }
        ).classicNodeProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(18);
    for (const [i, [native, reference]] of rows.entries())
      for (let c = 0; c < 4; c++)
        expect(
          Math.abs(native[c] - reference[c]),
          JSON.stringify([i, native, reference]),
        ).toBeLessThanOrEqual(2);
    for (const i of [2, 4, 6, 10, 12, 14, 16])
      expect(rows[i][0]).not.toEqual(rows[i + 1][0]);
  });
  test("Three normal node scene imports match r187 node renderer working color", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "normal-node-material-page.mjs",
      "[data-normal-node=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            normalNodeProbe(g: boolean): Promise<number[][][]>;
          }
        ).normalNodeProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(9);
    for (const [i, [native, reference]] of rows.entries())
      for (let c = 0; c < 4; c++)
        expect(
          Math.abs(native[c] - reference[c]),
          JSON.stringify([i, native, reference]),
        ).toBeLessThanOrEqual(2);
    expect(rows[0][0]).toEqual([55, 55, 255, 255]);
    expect(rows[1][0][0]).toBeLessThan(2);
  });
  test("Imported matcap node captures match Three with live tint and opacity", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "normal-node-material-page.mjs",
      "[data-normal-node=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            normalNodeProbe(g: boolean, matcap: boolean): Promise<number[][][]>;
          }
        ).normalNodeProbe(gpu, true),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(14);
    for (const [i, [native, reference]] of rows.entries())
      for (let c = 0; c < 4; c++)
        expect(
          Math.abs(native[c] - reference[c]),
          JSON.stringify([i, native, reference]),
        ).toBeLessThanOrEqual(2);
    for (const [, reference, restored] of rows)
      expect(restored).toEqual(reference);
    expect(rows[5][0][0]).toBeGreaterThan(rows[5][0][2] * 3);
    expect(rows[11][0][0] - rows[12][0][0]).toBeGreaterThan(50);
    expect(rows[9][0]).toEqual([0, 0, 0, 255]);
    expect(rows[10][0][0]).toBeGreaterThan(120);
    expect(rows[2][0]).not.toEqual(rows[3][0]);
  });
  test("authored toon gradient maps match r187 under changing light directions", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "toon-material-import-page.mjs",
      "[data-toon-import=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            toonImportProbe(g: boolean): Promise<number[][][]>;
          }
        ).toonImportProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(20);
    for (const [i, [native, reference]] of rows.entries())
      for (let c = 0; c < 4; c++)
        expect(
          Math.abs(native[c] - reference[c]),
          JSON.stringify([i, native, reference]),
        ).toBeLessThanOrEqual(2);
    expect(rows[2][0][0] - rows[1][0][0]).toBeGreaterThan(20);
    expect(rows[7][0][0] - rows[4][0][0]).toBeGreaterThan(65);
    expect(rows[8][0][1]).toBeLessThan(rows[4][0][1]);
  });
  test("Three toon node materials preserve light bands and constant surface inputs", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "toon-material-import-page.mjs",
      "[data-toon-import=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            toonImportProbe(g: boolean, node: boolean): Promise<number[][][]>;
          }
        ).toonImportProbe(gpu, true),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(52);
    for (const [i, [native, reference]] of rows.entries())
      for (let c = 0; c < 4; c++)
        expect(
          Math.abs(native[c] - reference[c]),
          JSON.stringify([i, native, reference]),
        ).toBeLessThanOrEqual(2);
    expect(rows[40][0]).toEqual([0, 0, 0, 255]);
    expect(rows[44][0][0]).toBeGreaterThan(0);
    expect(rows[16][0]).not.toEqual(rows[20][0]);
  });
  test("imported and exported Three shadow catchers preserve authored shadow tint", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "shadow-material-import-page.mjs",
      "[data-shadow-receiver-import=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            shadowReceiverImportProbe(
              g: boolean,
            ): Promise<[number[], number[], string, boolean, number, number][]>;
          }
        ).shadowReceiverImportProbe(gpu),
      info.project.name === "webgpu",
    );
    for (const [native, reference, type] of rows) {
      expect(type).toBe("ShadowMaterial");
      for (let i = 0; i < 8; i++)
        expect(
          Math.abs(native[i] - reference[i]),
          JSON.stringify(rows),
        ).toBeLessThanOrEqual(2);
    }
    expect(rows.map((row) => row.slice(3))).toEqual([
      [true, 0, 0.5],
      [true, 0xff2200, 0.8],
      [false, 0x4466ff, 1],
      [true, 0xff0000, 1],
    ]);
    expect(rows[0][0][0]).toBeLessThan(rows[0][0][4] - 20);
    expect(rows[1][0][0]).toBeGreaterThan(rows[1][0][4] + 100);
    expect(rows[2][0]).toEqual(rows[3][0]);
  });
  test("Three node shadow catchers preserve constant tint and opacity", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "shadow-node-material-page.mjs",
      "[data-shadow-node-import=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            shadowNodeImportProbe(
              g: boolean,
            ): Promise<[number[], number[], string, boolean, number, number][]>;
          }
        ).shadowNodeImportProbe(gpu),
      info.project.name === "webgpu",
    );
    for (const [native, reference, type] of rows) {
      expect(type).toBe("ShadowNodeMaterial");
      for (let i = 0; i < 8; i++)
        expect(
          Math.abs(native[i] - reference[i]),
          JSON.stringify(rows),
        ).toBeLessThanOrEqual(2);
    }
    expect(rows.map((row) => row.slice(3))).toEqual([
      [true, 0, 0.5],
      [true, 0xff8900, 0.4],
      [false, 0x4466ff, 1],
      [true, 0xff0000, 1],
    ]);
    expect(rows[0][0][0]).toBeLessThan(rows[0][0][4] - 20);
    expect(rows[1][0][0]).toBeGreaterThan(rows[1][0][4] + 50);
    expect(rows[2][0]).toEqual(rows[3][0]);
  });
  test("masked depth colors and coverage match r187 across packing modes", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "depth-material-page.mjs",
      "[data-depth-material=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            depthMaterialProbe(g: boolean, m: boolean): Promise<number[][][]>;
          }
        ).depthMaterialProbe(gpu, true),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(16);
    for (const [i, [native, reference]] of rows.entries()) {
      const hash = i % 4 === 1 || i % 4 === 2;
      for (let j = 4; j < 8; j++)
        expect(
          Math.abs(native[j] - reference[j]),
          JSON.stringify([i, native, reference]),
        ).toBeLessThanOrEqual(hash ? 38 : 0);
      if (!hash || i >= 4)
        expect(native.slice(0, 4)).toEqual(reference.slice(0, 4));
    }
    expect(rows[0][0].slice(4)).toEqual([0, 0, 0, 144]);
    expect(rows[4][0].slice(4)).toEqual([0, 144, 144, 144]);
    expect(rows[5][0][5]).toBeGreaterThan(20);
    expect(rows[5][0][5]).toBeLessThan(135);
    for (let i = 3; i < 16; i += 4)
      expect(rows[i][0].slice(4)).toEqual([144, 144, 144, 144]);
  });
  test("standalone projected depth packing matches r187 authored materials", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "depth-material-page.mjs",
      "[data-depth-material=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            depthMaterialProbe(g: boolean): Promise<number[][][]>;
          }
        ).depthMaterialProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(20);
    for (const [i, [native, reference]] of rows.entries()) {
      for (let j = 0; j < 4; j++)
        expect(
          Math.abs(native[j] - reference[j]),
          JSON.stringify([i, native, reference]),
        ).toBeLessThanOrEqual(1);
    }
    expect(rows[0][0]).toEqual([255, 255, 255, 191]);
    expect(rows[2][0]).toEqual([0, 0, 0, 191]);
    expect(rows[5][0]).toEqual([0, 0, 0, 0]);
    expect(rows[7][0]).toEqual([255, 255, 255, 255]);
    expect(rows[1][0]).not.toEqual(rows[3][0]);
  });
  test("mapped matcap capture matches r187 in tangent, object and bump modes", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "normal-material-page.mjs",
      "[data-normal-material=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            normalMaterialProbe(g: boolean, m: boolean): Promise<number[][][]>;
          }
        ).normalMaterialProbe(gpu, true),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(84);
    for (const [i, [native, reference]] of rows.entries())
      for (let c = 0; c < 4; c++)
        expect(
          Math.abs(native[c] - reference[c]),
          JSON.stringify([i, native, reference]),
        ).toBeLessThanOrEqual(3);
    for (const start of [36, 42, 48])
      expect(rows[start][0]).not.toEqual(rows[0][0]);
    expect(rows.slice(60, 66)).toEqual(rows.slice(36, 42));
  });
  test("standalone view normal colors match r187 authored materials", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "normal-material-page.mjs",
      "[data-normal-material=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            normalMaterialProbe(g: boolean): Promise<number[][][]>;
          }
        ).normalMaterialProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(84);
    for (const [native, reference] of rows)
      for (let i = 0; i < 4; i++)
        expect(
          Math.abs(native[i] - reference[i]),
          JSON.stringify([
            rows.findIndex((row) => row[0] === native),
            native,
            reference,
          ]),
        ).toBeLessThanOrEqual(2);
    expect(rows[0][0]).not.toEqual(rows[6][0]);
    expect(rows[0][0]).not.toEqual(rows[18][0]);
    for (const start of [36, 42, 48])
      expect(rows[start][0]).not.toEqual(rows[0][0]);
    expect(rows.slice(60, 66)).toEqual(rows.slice(36, 42));
  });
  test("r187 authored matcap fallback, capture and mapped tint match native pixels", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "matcap-default-page.mjs",
      "[data-matcap-default=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            matcapDefaultProbe(gpu: boolean): Promise<number[][][]>;
          }
        ).matcapDefaultProbe(gpu),
      info.project.name === "webgpu",
    );
    for (const [sample, reference] of rows)
      for (let i = 0; i < 3; i++)
        expect(
          Math.abs(sample[i] - reference[i]),
          JSON.stringify(rows),
        ).toBeLessThanOrEqual(2);
    expect(rows[0][0][0] - rows[1][0][0]).toBeGreaterThan(100);
    expect(rows[2][0].slice(0, 3)).toEqual([24, 190, 32]);
    expect(rows[3][0]).toEqual(rows[2][0]);
    expect(rows[6][0].slice(0, 3)).toEqual([0, 0, 0]);
    expect(rows[7][0].slice(0, 3)).toEqual([0, 0, 0]);
    for (const [sample, reference] of rows)
      expect(sample[3]).toBe(reference[3]);
    expect(rows[6][0][3]).toBeGreaterThan(64);
    expect(rows[6][0][3]).toBeLessThan(512);
    expect(rows[8][0]).toEqual(rows[0][0]);
    expect(rows[9][0]).toEqual(rows[1][0]);
    for (const [native, reference] of rows.slice(10)) {
      expect(Math.abs(native[4] - native[5])).toBeGreaterThan(30);
      for (const i of [4, 5])
        expect(
          Math.abs(native[i] - reference[i]),
          JSON.stringify(rows),
        ).toBeLessThanOrEqual(2);
    }
  });
  test("material visibility and grouped scene overrides match r187", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "material-visibility-page.mjs",
      "[data-material-visibility=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            materialVisibilityProbe(gpu: boolean): Promise<number[][][]>;
          }
        ).materialVisibilityProbe(gpu),
      info.project.name === "webgpu",
    );
    for (const [actual, expected] of rows) expect(actual).toEqual(expected);
    expect(rows[0][0]).toEqual([255, 0, 0, 0, 255, 0]);
    expect(rows[2][0]).toEqual([0, 0, 0, 0, 0, 255]);
    expect(rows[4][0]).toEqual([0, 0, 0, 0, 0, 0]);
  });
  test("independent tangent normal axes match r187 on base and clearcoat layers", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "normal-axis-scales-page.mjs",
      "[data-normal-axis-scales=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            normalAxisScales(gpu: boolean): Promise<number[][][]>;
          }
        ).normalAxisScales(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row).toHaveLength(4);
      expect(
        new Set(row.map(([, expected]) => expected)).size,
        JSON.stringify(rows),
      ).toBeGreaterThanOrEqual(3);
      for (const [actual, expected] of row)
        expect(
          Math.abs(actual - expected),
          JSON.stringify(rows),
        ).toBeLessThanOrEqual(2);
    }
  });
  test("PBR tinted dielectric and mixed-metal diffuse energy matches r187", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "retroreflection-page.mjs",
      "[data-retroreflection=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            retroreflectionProbe(
              gpu: boolean,
              dielectric: boolean,
            ): Promise<number[][]>;
          }
        ).retroreflectionProbe(gpu, true),
      info.project.name === "webgpu",
    );
    for (const [actual, expected] of rows)
      expect(
        Math.abs(actual - expected),
        JSON.stringify(rows),
      ).toBeLessThanOrEqual(3);
    expect(rows[2][0] - rows[0][0]).toBeGreaterThan(10);
  });
  test("PBR retroreflection matches r187 as the light crosses the mirror direction", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "retroreflection-page.mjs",
      "[data-retroreflection=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            retroreflectionProbe(gpu: boolean): Promise<number[][]>;
          }
        ).retroreflectionProbe(gpu),
      info.project.name === "webgpu",
    );
    for (const [actual, expected] of rows.slice(0, 8))
      expect(
        Math.abs(actual - expected),
        JSON.stringify(rows),
      ).toBeLessThanOrEqual(3);
    for (const [actual, expected] of rows.slice(8))
      expect(Math.abs(actual - expected), JSON.stringify(rows)).toBeLessThan(
        15,
      );
    expect(rows[10][0] - rows[8][0]).toBeGreaterThan(120);
    expect(rows[2][0] - rows[0][0]).toBeGreaterThan(30);
    expect(rows[4][0] - rows[6][0]).toBeGreaterThan(30);
  });
  test("PBR face normals match r187 before and after winding and normal-stream changes", async ({
    page,
  }, info) => {
    await loadProbe(page, "flat-shading-page.mjs", "[data-flat-shading=ready]");
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            flatShadingProbe(
              gpu: boolean,
            ): Promise<
              Array<{ phase: string; native: number[]; reference: number[] }>
            >;
          }
        ).flatShadingProbe(gpu),
      info.project.name === "webgpu",
    );
    for (const row of rows)
      for (let i = 0; i < 2; i++)
        expect(
          Math.abs(row.native[i] - row.reference[i]),
          JSON.stringify(rows),
        ).toBeLessThanOrEqual(3);
    expect(rows[0].native[0]).toEqual(rows[0].native[1]);
    expect(Math.abs(rows[1].native[0] - rows[1].native[1])).toBeGreaterThan(30);
    expect(rows[1].native).toEqual(rows[2].native);
    expect(rows[1].native).toEqual(rows[3].native);
    expect(rows[0].native).toEqual(rows[4].native);
  });
  test("renders LDraw conditional edges against r187 as the camera rotates", async ({
    page,
  }, info) => {
    await loadProbe(page, "ldraw-lines-page.ts", "[data-ldraw-lines='ready']");
    const rows = await page.evaluate(
      (gpu) => window.ldrawLinesProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toEqual([
      [32, 32],
      [0, 0],
      [32, 32],
    ]);
  });
  test("renders detailed seeded skyscraper facades against r187", async ({
    page,
  }, info) => {
    await loadProbe(page, "skyscraper-page.ts", "[data-skyscraper='ready']");
    const rows = await page.evaluate(
      (gpu) => window.skyscraperProbe(gpu),
      info.project.name === "webgpu",
    );
    for (const row of rows) {
      expect(row.pixels).toBeGreaterThan(2000);
      expect(row.silhouette).toBeLessThan(20);
      expect(row.colors).toBeGreaterThan(12);
      expect(row.dark).toBeGreaterThan(30);
      expect(row.light).toBeGreaterThan(40);
      expect(row.error, JSON.stringify(row)).toBeLessThan(9);
    }
  });
  test("tracks world-space soot and window dust as seeded towers move", async ({
    page,
  }, info) => {
    await loadProbe(page, "skyscraper-page.ts", "[data-skyscraper='ready']");
    for (const close of [false, true]) {
      const rows = await page.evaluate(
        ([gpu, c]) => window.skyscraperProbe(gpu, c, false, true),
        [info.project.name === "webgpu", close] as const,
      );
      for (const row of rows) {
        expect(row.silhouette).toBeLessThan(20);
        expect(row.error, JSON.stringify(row)).toBeLessThan(close ? 5 : 18);
        if (row.dx || row.dy) {
          expect(row.change).toBeGreaterThan(close ? 0.03 : 1);
          expect(
            Math.abs(row.change - row.referenceChange),
            JSON.stringify(row),
          ).toBeLessThan(2.3);
        }
      }
      expect(rows.length).toBe(6);
    }
  });
  test("reads scene background settings across changes of texture and mapping against r187", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "background-properties-page.mjs",
      "[data-background-properties='ready']",
    );
    type Row = {
      name: string;
      column: number;
      actual: number[];
      expected: number[];
    };
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            backgroundPropertyProbe(gpu: boolean): Promise<Row[]>;
          }
        ).backgroundPropertyProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(40);
    for (const { name, column: index, actual, expected } of rows)
      expect(actual, name + " column " + index).toEqual(expected);
    const column = (name: string, index: number) =>
      rows.find((row) => row.name === name && row.column === index)!.actual;
    for (const name of ["empty", "color", "uv", "cleared"])
      for (let index = 0; index < 4; index++)
        expect(column(name, index)).toEqual(column("default", index));
    expect(column("mapped", 0)).not.toEqual(column("default", 0));
    expect(column("changed", 0)).not.toEqual(column("mapped", 0));
    for (let index = -1; index < 4; index++)
      expect(column("revealed", index)).toEqual(column("changed", index));
    expect(column("uv", -1)).not.toEqual(column("changed", -1));
  });
  test("lights furnished glazing with a rotated scene environment against r187", async ({
    page,
  }, info) => {
    await loadProbe(page, "skyscraper-page.ts", "[data-skyscraper='ready']");
    const rows = await page.evaluate(
      (gpu) => window.skyscraperProbe(gpu, true, true),
      info.project.name === "webgpu",
    );
    for (const row of rows) {
      expect(row.error, JSON.stringify(row)).toBeLessThan(5);
      expect(Math.abs(row.change - row.referenceChange)).toBeLessThan(3);
      if (row.strength) expect(row.change).toBeGreaterThan(2);
    }
    expect(rows.length).toBe(8);
  });
  test("views furnished flats and shops from opposite sides of each pane against r187", async ({
    page,
  }, info) => {
    await loadProbe(page, "skyscraper-page.ts", "[data-skyscraper='ready']");
    const rows = await page.evaluate(
      (gpu) => window.skyscraperProbe(gpu, true),
      info.project.name === "webgpu",
    );
    for (const row of rows) {
      expect(row.pixels).toBe(96 * 96);
      expect(row.silhouette).toBe(0);
      expect(row.colors).toBeGreaterThan(10);
      expect(row.error, JSON.stringify(row)).toBeLessThan(4);
      if (row.angle > 0) {
        expect(row.change).toBeGreaterThan(20);
        expect(Math.abs(row.change - row.referenceChange)).toBeLessThan(4);
      }
    }
  });
  test("matches r187 seeded tree silhouettes and procedural bark", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "tree-generator-page.ts",
      "[data-tree-generator='ready']",
    );
    const rows = await page.evaluate(
      (gpu) => window.treeGeneratorProbe(gpu),
      info.project.name === "webgpu",
    );
    for (const row of rows) {
      expect(row.covered, JSON.stringify(row)).toBeGreaterThan(300);
      expect(row.mismatch, JSON.stringify(row)).toBeLessThan(12);
      expect(row.shades).toBeGreaterThan(3);
      expect(row.mean, JSON.stringify(row)).toBeLessThan(row.close ? 2 : 1);
      expect(row.maxError).toBeLessThanOrEqual(5);
    }
  });
  test("samples all scene depth cube faces like r187", async ({
    page,
  }, info) => {
    await loadProbe(page, "depth-cube-page.ts", "[data-depth-cube='ready']");
    const gpu = info.project.name === "webgpu";
    for (const reversed of [false, true]) {
      const rows = await page.evaluate(
        ({ gpu, reversed }) => window.depthCubeProbe(gpu, reversed),
        { gpu, reversed },
      );
      expect(rows.expected).toEqual([32, 64, 96, 128, 159, 191]);
      rows.actual.forEach((sample, i) => {
        const expected = rows.reversed
          ? 255 - rows.expected[i]
          : rows.expected[i];
        expect(
          Math.abs(sample - expected),
          JSON.stringify(rows),
        ).toBeLessThanOrEqual(1);
      });
    }
  });
  test("matches r187 classic environment reflection, refraction and blending", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "three-classic-materials-page.ts",
      "[data-classic-materials='ready']",
    );
    const rows = await page.evaluate(
      (gpu) => window.classicEnvironmentSamples(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(12);
    for (const row of rows)
      row.reference.forEach((value, i) =>
        expect(
          Math.abs(value - row.native[i]),
          JSON.stringify(row),
        ).toBeLessThanOrEqual(row.kind.includes("panorama") ? 4 : 2),
      );
    expect(rows[0].reference).not.toEqual(rows[1].reference);
    expect(rows[1].reference).not.toEqual(rows[3].reference);
  });
  test("matches Three classic and matcap alpha masks and hash coverage", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "three-classic-materials-page.ts",
      "[data-classic-materials='ready']",
    );
    const rows = await page.evaluate(
      (gpu) => window.classicAlphaSamples(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(14);
    for (const row of rows) {
      if (row.kind.endsWith("-map")) {
        expect(row.maxError, JSON.stringify(row)).toBeLessThanOrEqual(2);
        expect(row.reference).toEqual(
          row.kind === "opaque-map" ? [576, 576, 576, 576] : [0, 576, 576, 576],
        );
      } else if (row.kind === "cutoff" || row.kind === "transparent") {
        expect(row.reference).toEqual([0, 0, 576, 576]);
        expect(row.maxError, JSON.stringify(row)).toBeLessThanOrEqual(2);
      } else {
        expect(row.actual[0]).toBe(0);
        if (row.kind === "both") expect(row.actual[1]).toBe(0);
        expect(row.actual[3]).toBeGreaterThan(row.actual[2]);
        row.reference.forEach((n, i) =>
          expect(
            Math.abs(n - row.actual[i]),
            JSON.stringify(row),
          ).toBeLessThanOrEqual(45),
        );
      }
    }
  });
  test("matches authored Lambert and Phong scenes under ambient and direct lights", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "three-classic-materials-page.ts",
      "[data-classic-materials='ready']",
    );
    const frames = await page.evaluate(
      (gpu) => window.classicMaterialSamples(gpu),
      info.project.name === "webgpu",
    );
    expect(frames).toHaveLength(60);
    for (const frame of frames) {
      if (frame.name.endsWith("culled")) expect(frame.reference[0]).toBe(0);
      else if (frame.name.endsWith("mapped"))
        expect(frame.reference.slice(0, 3)).not.toEqual(
          frame.reference.slice(4, 7),
        );
      else expect(frame.reference[0], frame.name).toBeGreaterThan(3);
      frame.reference.forEach((channel, i) =>
        expect(
          Math.abs(channel - frame.native[i]),
          frame.name + " " + i + " " + JSON.stringify(frame),
        ).toBeLessThanOrEqual(2),
      );
    }
    for (const model of ["lambert", "phong"]) {
      const frame = (name: string) =>
        frames.find((f) => f.name === model + " " + name)!.reference;
      expect(frame("tangent-normal-negative")).not.toEqual(
        frame("tangent-normal"),
      );
      expect(frame("normal")).not.toEqual(frame("tangent-normal"));
      expect(frame("fold-flat")).not.toEqual(frame("fold-smooth"));
      expect(frame("fold-flat-no-stream")).toEqual(frame("fold-flat"));
      expect(frame("fold-flat-bump")).not.toEqual(frame("fold-flat"));
    }
    expect(frames.find((f) => f.name === "lambert sun")!.reference).not.toEqual(
      frames.find((f) => f.name === "phong sun")!.reference,
    );
    expect(frames[2].reference).not.toEqual(frames[0].reference);
  });
  test("light positions, targets, shadow matrices and projections match r187 across live poses", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "light-properties-page.mjs",
      "[data-light-properties='ready']",
    );
    type Sample = {
      kind: string;
      label: string;
      phase: number;
      x: number;
      y: number;
      actual: number[];
      expected: number[];
    };
    const samples = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            lightPropertyProbe(gpu: boolean): Promise<Sample[]>;
          }
        ).lightPropertyProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(samples).toHaveLength(112);
    for (const { kind, label, phase, x, y, actual, expected } of samples)
      expect(actual, [kind, label, phase, x, y].join(" ")).toEqual(expected);
    for (const kind of ["PointLight", "SpotLight", "DirectionalLight"]) {
      const value = (label: string, phase: number, x: number) =>
        samples.find(
          (p) =>
            p.kind === kind &&
            p.label === label &&
            p.phase === phase &&
            p.x === x,
        )!.actual;
      expect(value("position", 0, 17)).not.toEqual(value("position", 1, 17));
      expect(value("viewPosition", 0, 17)).not.toEqual(
        value("position", 0, 17),
      );
      expect(value("projectMesh", 1, 17)).not.toEqual(
        value("projectMesh", 1, 37),
      );
      if (kind !== "PointLight")
        expect(value("targetPosition", 0, 17)).not.toEqual(
          value("targetPosition", 1, 17),
        );
    }
  });
  test("object property attribute references match r187 for shared geometry and replaced streams", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "shader-buffer-attributes-page.mjs",
      "[data-buffer-attributes='ready']",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            attributePropertiesProbe(
              gpu: boolean,
              references: boolean,
            ): Promise<
              {
                name: string;
                phase: number;
                x: number;
                actual: number[];
                expected: number[];
              }[]
            >;
          }
        ).attributePropertiesProbe(gpu, true),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(96);
    for (const row of rows) {
      expect(
        row.actual,
        row.name + " phase " + row.phase + " at " + row.x,
      ).toEqual(row.expected);
      expect(row.expected[0]).toBeGreaterThan(0);
    }
    for (const name of new Set(rows.map((row) => row.name))) {
      const left = rows.find(
        (row) => row.name === name && row.phase === 0 && row.x === 12,
      );
      const right = rows.find(
        (row) => row.name === name && row.phase === 0 && row.x === 44,
      );
      expect(left?.actual, name).not.toEqual(right?.actual);
    }
  });
  test("typed buffer attributes and indexed vertex colors match r187 across stream edits", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "shader-buffer-attributes-page.mjs",
      "[data-buffer-attributes='ready']",
    );
    type Sample = {
      name: string;
      phase: number;
      x: number;
      actual: number[];
      expected: number[];
    };
    const samples = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            attributePropertiesProbe(gpu: boolean): Promise<Sample[]>;
          }
        ).attributePropertiesProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(samples).toHaveLength(216);
    for (const s of samples)
      expect(s.actual, [s.name, s.phase, s.x].join(" ")).toEqual(s.expected);
    const value = (name: string, phase: number, x = 12) =>
      samples.find((r) => r.name === name && r.phase === phase && r.x === x)!
        .actual;
    expect(value("vertexColor1", 0)).toEqual([255, 255, 255, 255]);
    expect(value("vertexColor0", 0)).toEqual([255, 255, 255, 255]);
    expect(value("vertexColor2", 1)).not.toEqual(value("vertexColor1", 1));
    for (const factory of [
      "bufferAttribute",
      "dynamicBufferAttribute",
      "instancedBufferAttribute",
      "instancedDynamicBufferAttribute",
    ])
      for (const shape of ["float", "vec3", "mat3", "mat4"]) {
        const name = factory + "-" + shape;
        expect(value(name, 0)).not.toEqual(value(name, 1));
        if (factory.startsWith("instanced"))
          expect(value(name, 1, 19)).not.toEqual(value(name, 1, 44));
      }
  });
  test("motion vectors match r187 over camera, object and vertex history", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "shader-velocity-page.mjs",
      "[data-velocity-ready='yes']",
    );
    type Sample = {
      ortho: boolean;
      phase: string;
      side: string;
      x: number;
      actual: number[];
      expected: number[];
    };
    const samples = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            velocityProbe(gpu: boolean): Promise<Sample[]>;
          }
        ).velocityProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(samples).toHaveLength(96);
    for (const s of samples)
      expect(s.actual, [s.ortho, s.phase, s.side, s.x].join(" ")).toEqual(
        s.expected,
      );
    for (const ortho of [true, false]) {
      const vector = (phase: string, side = "left") =>
        samples
          .find(
            (s) => s.ortho === ortho && s.phase === phase && s.side === side,
          )!
          .actual.slice(0, 2);
      expect(vector("initial")).toEqual([128, 128]);
      expect(vector("settled")).toEqual(vector("initial"));
      expect(vector("unjittered")).toEqual(vector("initial"));
      expect(vector("object")[0]).toBeGreaterThan(128);
      expect(vector("object", "right")[0]).toBeLessThan(128);
      expect(vector("camera")).not.toEqual(vector("initial"));
      expect(vector("localVertex")).not.toEqual(vector("previousVertex"));
    }
  });
  test("matches Three light radiometry in imported mesh scenes", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "three-object-optics-page.ts",
      "[data-three-object-optics='ready']",
    );
    const rows = await page.evaluate(
      (backend) => window.threeObjectOpticsSample(backend),
      info.project.name === "webgpu" ? ("webgpu" as const) : ("webgl" as const),
    );
    for (const row of rows) {
      expect(row[0]).toBeGreaterThan(12);
      for (let c = 0; c < 4; c++)
        expect(Math.abs(row[c] - row[4 + c])).toBeLessThanOrEqual(2);
    }
  });
  test("renders native materials from authored r187 material JSON", async ({
    page,
  }, info) => {
    const texture = new THREE.DataTexture(Uint8Array.of(255, 0, 0, 255), 1, 1);
    const docs = [
      new THREE.MeshBasicMaterial({ color: 0x808080, map: texture }),
      new THREE.MeshPhysicalMaterial({
        color: 0,
        emissive: 0x008000,
        emissiveIntensity: 2,
        clearcoat: 0.7,
      }),
    ].map((m) => m.toJSON());
    await loadProbe(
      page,
      "three-material-page.ts",
      "[data-three-material='ready']",
    );
    const reads = await page.evaluate(
      ([backend, docs, uuid]) => window.threeMaterialProbe(backend, docs, uuid),
      [
        info.project.name === "webgpu" ? "webgpu" : "webgl",
        docs,
        texture.uuid,
      ] as const,
    );
    expect(reads).toEqual([
      [55, 0, 0, 255],
      // The clearcoat transmits 1 - 0.7 * 0.04 at normal incidence.
      [
        0,
        Math.round(255 * new THREE.Color(0x008000).g * 2 * (1 - 0.7 * 0.04)),
        0,
        255,
      ],
    ]);
  });
  test("compares cube texture accessors, mapping and independent bindings with r187", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "cube-accessors-page.mjs",
      "[data-cube-accessors='ready']",
    );
    type Row = {
      mode: string;
      direction: number;
      variant: number;
      max: number;
      center: number[];
    };
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            cubeAccessorProbe(gpu: boolean): Promise<Row[]>;
          }
        ).cubeAccessorProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(104);
    for (const mode of ["boxDirection", "boxSample"]) {
      const projected = rows.filter((row) => row.mode === mode);
      expect(
        new Set(projected.map((row) => row.center.join(","))).size,
      ).toBeGreaterThan(5);
    }
    const bases = rows.filter((r) => r.mode === "base" && r.variant === 0);
    expect(new Set(bases.map((r) => r.center[0])).size).toBe(6);
    for (const mode of ["base", "class", "clone", "uniform", "bias"]) {
      const samples = rows.filter((r) => r.mode === mode);
      for (const base of samples.filter((r) => r.variant === 0)) {
        const changed = samples.find(
          (r) => r.direction === base.direction && r.variant !== 0,
        )!;
        expect(changed.center).not.toEqual(base.center);
        if (mode === "uniform") {
          expect(changed.center[0]).toBe(base.center[0]);
          expect(changed.center[1]).toBe(base.center[1] + 51);
        }
      }
    }
    for (const mode of [
      "reflect",
      "refract",
      "reflectVector",
      "refractVector",
      "reflectView",
      "refractView",
    ]) {
      const mapped = rows.filter((r) => r.mode === mode);
      expect(
        new Set(mapped.map((r) => r.center.join(","))).size,
      ).toBeGreaterThan(1);
    }
    for (const path of ["reflect", "refract"]) {
      const perspective = rows.filter((row) => row.variant === 1);
      expect(
        perspective.find((row) => row.mode === path + "View")!.center,
      ).not.toEqual(
        perspective.find((row) => row.mode === path + "Vector")!.center,
      );
    }
    for (const row of rows)
      expect(row.max, JSON.stringify(row)).toBeLessThanOrEqual(1);
  });
  test("compares 2D texture accessors and bicubic mip filtering against r187", async ({
    page,
  }, info) => {
    await loadProbe(page, "bicubic-texture-page.mjs", "[data-bicubic='ready']");
    type Row = {
      mode: string;
      repeat: boolean;
      lod: number;
      max: number;
      different: number;
      range: number;
      bindingError: number;
    };
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as { bicubicProbe(gpu: boolean): Promise<Row[]> }
        ).bicubicProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(70);
    for (const row of rows) {
      expect(row.max, JSON.stringify(row)).toBeLessThanOrEqual(1);
      if (row.mode === "constructor") expect(row.different).toBe(0);
      if (row.mode === "uniform")
        expect(row.bindingError).toBeLessThanOrEqual(1);
      if ((row.mode === "level" || row.mode === "strength") && row.lod < 2) {
        expect(row.different).toBeGreaterThan(30);
        expect(row.range).toBeGreaterThan(25);
      }
      if (row.lod === 4) expect(row.range).toBe(0);
    }
  });
  test("triplanar sampling matches r187 with shared, independent, and omitted axis textures", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "triplanar-texture-page.ts",
      "[data-triplanar-texture='ready']",
    );
    const rows = await page.evaluate(
      (gpu) => window.triplanarTextureProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(new Set(rows.map((row) => row.expected.join(","))).size).toBe(5);
    for (const row of rows) expect(row.actual, row.mode).toEqual(row.expected);
  });
  test("samples imported TSL TextureNodes with authored transforms, secondary UVs and explicit LOD", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "three-texture-nodes-page.ts",
      "[data-three-texture-nodes='ready']",
    );
    const rows = await page.evaluate(
      (gpu) => window.threeTextureNodes(gpu),
      info.project.name === "webgpu",
    );
    expect(new Set(rows.map((row) => row.expected.join(","))).size).toBe(4);
    for (const row of rows)
      expect(row.actual, JSON.stringify(rows)).toEqual(row.expected);
  });
  test("loads all six ordinary cube image URLs with r187 pixel orientation", async ({
    page,
  }, info) => {
    test.skip(
      info.project.name === "webgpu",
      "The browser image decoder is shared by both renderers.",
    );
    await loadProbe(page, "cube-url-loader-page.ts", "[data-cube-url='ready']");
    const { native, reference } = await page.evaluate(() =>
      window.cubeUrlProbe(),
    );
    for (let face = 0; face < 6; face++)
      for (let y = 0; y < 2; y++)
        for (let x = 0; x < 2; x++) {
          const offset = 4 * (face * 4 + y * 2 + x),
            expected = 4 * (y * 2 + 1 - x);
          const source = reference[face === 0 ? 1 : face === 1 ? 0 : face];
          expect(native.slice(offset, offset + 4)).toEqual(
            source.slice(expected, expected + 4),
          );
        }
  });
  test("renders a shared r187 TSL uniform and color expression from node material JSON", async ({
    page,
  }, info) => {
    const factor = uniform(0.25),
      source = new MeshBasicNodeMaterial();
    source.colorNode = mix(
      vec3(0.2, 0.4, 0.6),
      vec3(0.6, 0.8, 0.2),
      factor,
    ).mul(factor.add(1));
    await loadProbe(
      page,
      "three-material-page.ts",
      "[data-three-material='ready']",
    );
    const [pixel] = await page.evaluate(
      ([backend, material]) =>
        window.threeMaterialProbe(backend, [material], ""),
      [
        info.project.name === "webgpu" ? "webgpu" : "webgl",
        source.toJSON(),
      ] as const,
    );
    [0.375, 0.625, 0.625, 1].forEach((value, index) =>
      expect(
        Math.abs(pixel[index] - Math.round(255 * value)),
      ).toBeLessThanOrEqual(1),
    );
    source.dispose();
  });
  test("samples serialized Three DataTexture images with r187 wrapping, flip and sRGB transfer", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "three-texture-page.ts",
      "[data-three-texture='ready']",
    );
    const results = await page.evaluate(
      (gpu) => window.fourThreeTexture(gpu),
      info.project.name === "webgpu",
    );
    for (const result of results) {
      expect(result.colors).toBe(4);
      expect(result.error).toBeLessThanOrEqual(1);
    }
  });
  test("RGBA shader transfers, RGB color spaces and alpha conventions agree with r187", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "shader-display-colors-page.mjs",
      "[data-display-colors=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            displayColorsProbe(gpu: boolean): Promise<
              {
                op: string;
                actual: number[];
                expected: number[];
                reference: number[];
              }[]
            >;
          }
        ).displayColorsProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(96);
    expect(new Set(rows.map((r) => r.op)).size).toBe(9);
    for (const row of rows)
      for (const [i, expected] of row.expected.entries()) {
        const unit =
          2 ** Math.max(-24, Math.floor(Math.log2(Math.abs(expected))) - 10);
        for (const value of [row.actual[i], row.reference[i]])
          expect(
            Math.abs(value - expected),
            JSON.stringify(row),
          ).toBeLessThanOrEqual(unit * 0.55);
        expect(row.actual[i], JSON.stringify(row)).toBe(row.reference[i]);
      }
  });
  test("six HDR tone curves, constructor, factory and live renderer exposure agree with r187", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "shader-tone-mapping-page.mjs",
      "[data-tone-mapping=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            toneMappingProbe(gpu: boolean): Promise<
              {
                mode: string;
                path: string;
                index: number;
                alpha: number;
                actual: number[];
                reference: number[];
                expected?: number[];
              }[]
            >;
          }
        ).toneMappingProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(147);
    expect(
      new Set(
        rows.filter((row) => row.path === "function").map((row) => row.mode),
      ).size,
    ).toBe(6);
    for (const row of rows) {
      expect(row.actual[3], JSON.stringify(row)).toBe(row.alpha);
      for (const [i, reference] of row.reference.entries()) {
        const unit =
          2 ** Math.max(-24, Math.floor(Math.log2(Math.abs(reference))) - 10);
        expect(
          Math.abs(row.actual[i] - reference),
          JSON.stringify(row),
        ).toBeLessThanOrEqual(unit);
        if (row.expected) {
          const target = row.expected[i];
          const error =
            2 ** Math.max(-24, Math.floor(Math.log2(Math.abs(target))) - 10);
          for (const measured of [row.actual[i], reference])
            expect(
              Math.abs(measured - target),
              JSON.stringify(row),
            ).toBeLessThanOrEqual(0.55 * error);
        }
      }
    }
  });
  test("samples and releases caller-owned 2D textures on their originating device", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "external-texture-page.ts",
      "[data-external-texture='ready']",
    );
    const result = await page.evaluate(
      (b) => window.fourExternalTexture(b as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    expect(result).toEqual({
      pixels: [
        [202, 14, 27, 255],
        [37, 119, 233, 255],
        [37, 119, 233, 255],
      ],
      prepared: true,
      disposed: false,
      foreignRejected: true,
    });
  });
  test("compressed cube faces and authored levels sample like r187", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "compressed-cube-page.ts",
      "[data-compressed-cube='ready']",
    );
    const values = await page.evaluate(
      (gpu) => window.compressedCubeProbe(gpu),
      info.project.name === "webgpu",
    );
    test.skip(values === null, "BC1 compressed cube textures unavailable");
    expect(values).toHaveLength(12);
    expect(new Set(values!.map((v) => v.reference.join(","))).size).toBe(6);
    for (const result of values!)
      expect(result.native).toEqual(result.reference);
  });
  test("negotiates compressed texture formats and samples authored block mips", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "compressed-texture-page.ts",
      "[data-compressed='ready']",
    );
    const result = await page.evaluate(
      (b) => window.fourCompressedSampling(b as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    expect([...result.formats].sort()).toEqual(result.expected.sort());
    expect(result.error).toBe(0);
    for (const { format, values } of result.arrayReads) {
      expect(values, format).toHaveLength(8);
      for (const [i, rgba] of values.entries()) {
        const green = i === 1 || i === 2 || i === 6 || i === 7;
        expect(rgba[green ? 1 : 0], format).toBeGreaterThan(249);
        expect(rgba[green ? 0 : 1], format).toBeLessThan(5);
        expect(rgba[3], format).toBe(255);
      }
    }
    for (let i = 0; i < result.reads.length; i++) {
      const [r, g, b, a] = result.reads[i];
      const green = i % 2 === 1 && i < result.formats.length * 2;
      const format = result.formats[Math.floor(i / 2)] ?? "rgba8unorm";
      const scalar = format.startsWith("bc4-") || format.startsWith("eac-r11");
      if (green && scalar) expect(g).toBe(0);
      else
        expect(green ? g : r).toBeGreaterThan(
          format.startsWith("bc6h-") ? 228 : 249,
        );
      expect(green ? r : g).toBeLessThan(5);
      expect(b).toBeLessThan(5);
      expect(a).toBe(255);
    }
  });
  test("preserves RGBA32F sampling precision and dirty uploads across both sampling paths", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "float32-texture-page.ts",
      "[data-float32-texture='ready']",
    );
    const backend = info.project.name === "webgpu" ? "webgpu" : "webgl";
    const hardware = await page.evaluate(async (b) => {
      if (b === "webgl") {
        const gl = document.createElement("canvas").getContext("webgl2");
        const linear = !!gl?.getExtension("OES_texture_float_linear");
        return {
          linear,
          mips: linear && !!gl?.getExtension("EXT_color_buffer_float"),
        };
      }
      const gpu = (
        navigator as Navigator & {
          gpu?: {
            requestAdapter(): Promise<{
              features: { has(value: string): boolean };
            } | null>;
          };
        }
      ).gpu;
      const linear =
        (await gpu?.requestAdapter())?.features.has("float32-filterable") ??
        false;
      return { linear, mips: linear };
    }, backend);
    const modes: ("load" | "linear" | "mipmap")[] = ["load"];
    if (hardware.linear) modes.push("linear");
    if (hardware.mips) modes.push("mipmap");
    for (const mode of modes) {
      const colors = await page.evaluate(
        ({ backend, mode }) =>
          window.sampleFloat32(backend as "webgl" | "webgpu", mode),
        { backend, mode },
      );
      expect(colors, mode).toEqual([
        [255, 128, 64, 255],
        [64, 255, 128, 255],
      ]);
    }
    if (backend === "webgpu" && hardware.linear) {
      const colors = await page.evaluate(async () => {
        const gpu = (
          navigator as Navigator & {
            gpu: { requestAdapter(): Promise<object> };
          }
        ).gpu;
        const adapter = await gpu.requestAdapter();
        const proto = Object.getPrototypeOf(adapter) as object;
        const original = Object.getOwnPropertyDescriptor(proto, "features")!;
        Object.defineProperty(proto, "features", {
          ...original,
          get() {
            const features = original.get!.call(this) as ReadonlySet<string>;
            return {
              has(name: string) {
                return name !== "float32-filterable" && features.has(name);
              },
            };
          },
        });
        try {
          return await window.sampleFloat32("webgpu", "load");
        } finally {
          Object.defineProperty(proto, "features", original);
        }
      });
      expect(colors).toEqual([
        [255, 128, 64, 255],
        [64, 255, 128, 255],
      ]);
    }
  });
  test("normalized R8 and RG8 preserve tight rows, partial uploads and slice channels", async ({
    page,
  }, info) => {
    await loadProbe(page, "narrow-texture-page.ts", "[data-narrow='ready']");
    const results = await page.evaluate(
      (b) => window.fourNarrowTextures(b as "webgpu" | "webgl"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    const expected: number[][] = [];
    for (const channels of [1, 2]) {
      const full = Array.from({ length: 6 }, (_, i) => [
        20 + 10 * i * channels,
        channels === 2 ? 30 + 10 * i * channels : 0,
        0,
        255,
      ]).flat();
      const changed = full.slice();
      changed[4 * 4] = 203;
      expected.push(full, changed);
      for (let d = 0; d < 2; d++)
        expected.push(
          [64, channels === 2 ? 80 : 0, 0, 255],
          [d === 0 ? 0 : 64, channels === 2 ? (d === 0 ? 16 : 80) : 0, 0, 255],
          [255, channels === 2 ? 64 : 0, 0, 255],
        );
    }
    for (const signed of [true, false]) {
      const raw = [
        0, 127, 128, 255, 17, 33, 250, 129, 254, 1, 2, 200, 22, 55, 77, 99, 11,
        13, 17, 19, 255, 128, 127, 0,
      ];
      const encode = (x: number) => (signed ? (x + 128) % 256 : x);
      expected.push(raw.map(encode));
      raw.splice(16, 4, 197, 250, 2, 1);
      expected.push(raw.map(encode));
    }
    expect(results).toEqual(expected);
  });
  test("samples a native KTX2 ASTC cube-array face with its authored orientation and mips", async ({
    page,
  }, info) => {
    await loadProbe(page, "ktx2-block-page.ts", "[data-ktx-blocks='ready']");
    const pixels = await page.evaluate(
      (b) => window.fourKtxBlocks(b as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    test.skip(pixels === null, "Adapter cannot sample ASTC 4×4");
    expect(pixels).toHaveLength(5);
    // Four oriented base blocks from one layer/face and its green mip.
    const expected = [
      [88, 0, 26, 255],
      [88, 0, 12, 255],
      [88, 0, 3, 255],
      [88, 0, 0, 255],
      [88, 253, 0, 255],
    ];
    for (const [i, pixel] of pixels!.entries())
      for (const [c, value] of pixel.entries())
        expect(Math.abs(value - expected[i][c])).toBeLessThanOrEqual(2);
  });
  test("bitmap copy, completed texture preparation, and regional uploads preserve pixels", async ({
    page,
  }, info) => {
    const result = await build({
      logLevel: "error",
      build: {
        write: false,
        minify: false,
        target: "es2022",
        lib: {
          entry: fileURLToPath(
            new URL("texture-upload-page.ts", import.meta.url),
          ),
          formats: ["es"],
        },
      },
    });
    const output = Array.isArray(result) ? result[0] : result;
    if (!("output" in output)) throw new Error("Missing fixture bundle");
    const code = output.output
      .filter((chunk) => chunk.type === "chunk")
      .map((chunk) => chunk.code)
      .join("\n");
    await page.goto("http://localhost:4173/");
    await page.setContent("<!doctype html><body></body>");
    await page.addScriptTag({ type: "module", content: code });
    await page.waitForSelector("body[data-texture-ready='1']", {
      state: "attached",
    });
    const backend = info.project.name === "webgpu" ? "webgpu" : "webgl";
    const pixels = await page.evaluate(
      async (b) => window.fourTextureProbe!(b as "webgl" | "webgpu"),
      backend,
    );
    expect(pixels.framePixels).toEqual(pixels.initial);
    expect(pixels.polledPixels).toEqual([
      [255, 0, 0, 255],
      [0, 255, 0, 255],
    ]);
    expect(pixels.prepared).toEqual([true, true]);
    expect(pixels.snapshot).toEqual(pixels.copied);
    expect(pixels.copied).toEqual([
      0, 0, 255, 255, 0, 0, 255, 255, 255, 0, 0, 255, 255, 0, 0, 255,
    ]);
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 4; x++) {
        const start = (y * 4 + x) * 4;
        expect(pixels.initial.slice(start, start + 4)).toEqual(
          y < 2 ? [0, 0, 255, 255] : [255, 0, 0, 255],
        );
        expect(pixels.changed.slice(start, start + 4)).toEqual(
          y < 2
            ? x < 2
              ? [0, 255, 0, 255]
              : [0, 0, 255, 255]
            : [255, 0, 0, 255],
        );
      }
  });
}
