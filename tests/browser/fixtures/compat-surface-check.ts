import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

/** Compare native depth bytes and encoded view normals on each GPU backend. */
export function registerSurfaceTest(gpu: boolean) {
  test("samples linear CUBE and browser-decoded image tables on a mesh", async ({
    page,
  }) => {
    await loadProbe(
      page,
      "compat-color-tables-page.mjs",
      "[data-lut-sample=ready]",
    );
    const pixels = await page.evaluate(
      (enabled) =>
        (
          window as unknown as { sampleTables(gpu: boolean): Promise<number[]> }
        ).sampleTables(enabled),
      gpu,
    );
    const green = [0, 255, 0, 255],
      red = [255, 0, 0, 255];
    expect(pixels).toEqual([
      0,
      0,
      255,
      255,
      ...green,
      ...red,
      ...green,
      ...red,
    ]);
  });

  test("exports a live half-float target and samples the recovered HDR texture", async ({
    page,
  }) => {
    await loadProbe(
      page,
      "compat-hdr-target-page.mjs",
      "[data-hdr-export=ready]",
    );
    const result = await page.evaluate(
      (enabled) =>
        (
          window as unknown as { roundTripHdr(gpu: boolean): Promise<number[]> }
        ).roundTripHdr(enabled),
      gpu,
    );
    expect(result).toEqual([97, 2, 0.5, 0.25, 1, 255, 128, 64, 255]);
  });

  test("samples GGX reflectance and switches to diffuse on the same mesh", async ({
    page,
  }) => {
    await loadProbe(
      page,
      "compat-surface-page.mjs",
      "[data-compat-surface=ready]",
    );
    const frames = await page.evaluate(
      (enabled) =>
        (
          window as unknown as {
            compatLightResponse(gpu: boolean): Promise<number[][]>;
          }
        ).compatLightResponse(enabled),
      gpu,
    );
    // For texels (1,4) and (13,4), use tint * R + G from the recorded half-float table.
    // The final frame uses tint divided by pi.
    const expected = [
      [203, 100, 75, 255],
      [130, 46, 25, 255],
      [61, 20, 10, 255],
    ];
    expect(frames).toHaveLength(expected.length);
    expected.forEach((row, i) =>
      row.forEach((v, c) =>
        expect(
          Math.abs(v - frames[i][c]),
          JSON.stringify(frames),
        ).toBeLessThanOrEqual(1),
      ),
    );
  });
  test("renders packed mesh depths and camera-space normals through live material changes", async ({
    page,
  }) => {
    await loadProbe(
      page,
      "compat-surface-page.mjs",
      "[data-compat-surface=ready]",
    );
    const frames = await page.evaluate(
      (enabled) =>
        (
          window as unknown as {
            compatSurfacePasses(gpu: boolean): Promise<number[][]>;
          }
        ).compatSurfacePasses(enabled),
      gpu,
    );
    const expected = [
      [191, 191, 191, 128],
      [64, 128, 0, 255],
      [64, 128, 128, 255],
      [64, 128, 128, 0],
      [255, 0, 0, 255],
      [223, 223, 223, 128],
      [191, 191, 191, 128],
      [128, 128, 255, 255],
      [238, 128, 191, 255],
      [218, 128, 218, 255],
      [128, 128, 255, 255],
      [218, 128, 218, 255],
      [64, 0, 0, 255],
      [191, 0, 0, 255],
      [255, 0, 0, 255],
      [255, 0, 255, 255],
      [0, 0, 255, 255],
      [255, 0, 0, 255],
    ];
    expect(frames).toHaveLength(expected.length);
    expected.forEach((sample, index) =>
      sample.forEach((value, channel) =>
        expect(
          Math.abs(value - frames[index][channel]),
          JSON.stringify(frames),
        ).toBeLessThanOrEqual(1),
      ),
    );
  });

  test("composites ShadowMaterial only where a receiving surface is occluded", async ({
    page,
  }) => {
    await loadProbe(
      page,
      "compat-surface-page.mjs",
      "[data-compat-surface=ready]",
    );
    const frames = await page.evaluate(
      (enabled) =>
        (
          window as unknown as {
            compatShadowPasses(gpu: boolean): Promise<number[][][]>;
          }
        ).compatShadowPasses(enabled),
      gpu,
    );
    const [off, half, alpha, tint, dimmed, disabled, noCaster] = frames;
    const background = [64, 128, 255, 255];
    for (const frame of [off, disabled, noCaster])
      expect(frame).toEqual([background, background]);
    expect(half[1]).toEqual(background);
    expect(half[0]).toEqual([32, 64, expect.any(Number), 255]);
    expect([127, 128]).toContain(half[0][2]);
    expect(alpha[1][3]).toBe(0);
    expect([127, 128]).toContain(alpha[0][3]);
    expect(tint).toEqual([[255, 0, 0, 255], background]);
    expect(dimmed[1]).toEqual(background);
    [112, 96, 191, 255].forEach((value, channel) =>
      expect(Math.abs(dimmed[0][channel] - value)).toBeLessThanOrEqual(1),
    );
  });
  test("Lambert and Phong surfaces respond to scene lights, material edits and maps", async ({
    page,
  }) => {
    await loadProbe(
      page,
      "compat-surface-page.mjs",
      "[data-compat-surface=ready]",
    );
    const frames = await page.evaluate(
      (enabled) =>
        (
          window as unknown as {
            compatClassicPasses(gpu: boolean): Promise<number[][]>;
          }
        ).compatClassicPasses(enabled),
      gpu,
    );
    const expected = [
      [64, 32, 16, 255],
      [32, 0, 16, 255],
      [0, 255, 0, 255],
      [32, 16, 8, 255],
      [255, 0, 0, 255],
      [0, 0, 255, 255],
      [128, 0, 128, 255],
      [0, 0, 0, 255],
      // At normal incidence and intensity π the normalized specular lobe
      // contributes (shininess / 2 + 1) / 4 times the Fresnel color.
      [32, 64, 0, 255],
      [64, 128, 0, 255],
      [32, 64, 0, 255],
      [64, 0, 64, 255],
      [0, 255, 0, 255],
      [64, 0, 64, 255],
    ];
    expect(frames).toHaveLength(expected.length);
    expected.forEach((sample, index) =>
      sample.forEach((value, channel) =>
        expect(
          Math.abs(value - frames[index][channel]),
          JSON.stringify(frames),
        ).toBeLessThanOrEqual(1),
      ),
    );
  });

  test("MeshToonMaterial matches recorded r187 pixels and responds to live local and directional lights", async ({
    page,
  }) => {
    await loadProbe(page, "compat-toon-page.mjs", "[data-compat-toon=ready]");
    const rows = await page.evaluate(
      (enabled) =>
        (
          window as unknown as {
            compatToonPasses(gpu: boolean): Promise<number[][][]>;
          }
        ).compatToonPasses(enabled),
      gpu,
    );
    expect(rows).toHaveLength(25);
    rows.forEach(([sample, expected], index) => {
      expect(sample).toHaveLength(4);
      expected.forEach((value, channel) =>
        expect(
          Math.abs(value - sample[channel]),
          JSON.stringify({ index, sample, expected }),
        ).toBeLessThanOrEqual(2),
      );
    });
  });

  test("framebuffer copy preserves the selected pixels across renders", async ({
    page,
  }) => {
    await loadProbe(
      page,
      "compat-frame-copy-page.mjs",
      "[data-compat-copy=ready]",
    );
    expect(
      await page.evaluate(
        (enabled) =>
          (
            window as unknown as {
              compatFrameCopy(gpu: boolean): Promise<unknown>;
            }
          ).compatFrameCopy(enabled),
        gpu,
      ),
    ).toEqual([[255, 0, 0, 255], [0, 255, 0, 255], 2]);
  });

  test("CubeCamera captures and samples all six directions, then refreshes a single face", async ({
    page,
  }) => {
    await loadProbe(
      page,
      "compat-cube-target-page.mjs",
      "[data-compat-cube=ready]",
    );
    const pixels = await page.evaluate(
      (enabled) =>
        (
          window as unknown as {
            compatCubePasses(gpu: boolean): Promise<number[][]>;
          }
        ).compatCubePasses(enabled),
      gpu,
    );
    const colors = [
      [255, 0, 0, 255],
      [0, 255, 0, 255],
      [0, 0, 255, 255],
      [255, 255, 0, 255],
      [255, 0, 255, 255],
      [0, 255, 255, 255],
    ];
    expect(pixels).toEqual([
      ...colors,
      ...colors,
      colors[3],
      [255, 255, 255, 255],
      colors[0],
    ]);
  });

  test("layered render targets preserve neighboring slices, mips and sampled colors", async ({
    page,
  }) => {
    await loadProbe(
      page,
      "compat-layered-target-page.mjs",
      "[data-compat-layers=ready]",
    );
    const rows = await page.evaluate(
      (enabled) =>
        (
          window as unknown as {
            compatLayerPasses(gpu: boolean): Promise<number[][]>;
          }
        ).compatLayerPasses(enabled),
      gpu,
    );
    const red = [255, 0, 0, 255],
      blue = [0, 0, 255, 255],
      green = [0, 255, 0, 255],
      yellow = [255, 255, 0, 255];
    const sequence = [
      red,
      blue,
      green,
      yellow,
      [0, 0, 0, 0],
      green,
      blue,
      yellow,
      red,
      [255, 0, 255, 255],
    ];
    expect(rows).toEqual([
      ...sequence,
      ...sequence,
      ...sequence,
      red,
      red,
      yellow,
      yellow,
      Array(4).fill(15360),
      Array(4).fill(255),
    ]);
  });

  test("typed MaterialX math, live lighting and texture filters produce matching pixels", async ({
    page,
  }) => {
    await loadProbe(
      page,
      "compat-tsl-methods-page.mjs",
      "[data-compat-tsl-methods=ready]",
    );
    const rows = await page.evaluate(
      (enabled) =>
        (
          window as unknown as {
            compatTslMethodPasses(
              gpu: boolean,
            ): Promise<[string, number[], number[]][]>;
          }
        ).compatTslMethodPasses(enabled),
      gpu,
    );
    expect(rows).toHaveLength(69);
    for (const [name, actual, expected] of rows) {
      expected.forEach((value, i) =>
        expect(
          Math.abs(actual[i] - value),
          JSON.stringify({ name, actual, expected }),
        ).toBeLessThanOrEqual(1),
      );
    }
  });
}
