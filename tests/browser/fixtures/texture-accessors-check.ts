import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

export function registerTextureAccessorTests() {
  test("volume normals, face precedence and center samples match r187", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "volume-normal-page.mjs",
      "[data-volume-normal='ready']",
    );
    const frames = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            volumeNormalProbe(
              gpu: boolean,
            ): Promise<{ actual: number[]; expected: number[] }[]>;
          }
        ).volumeNormalProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(frames).toHaveLength(12);
    for (const { actual, expected } of frames) expect(actual).toEqual(expected);
    for (const { actual } of frames.slice(10)) {
      expect(
        actual.some(
          (value, i) => i % 4 === 0 && Math.abs(value - actual[i + 1]) > 8,
        ),
      ).toBe(true);
    }
    const axes = [
      [255, 128, 128],
      [128, 255, 128],
      [128, 128, 255],
      [0, 128, 128],
      [128, 0, 128],
      [128, 128, 0],
    ];
    for (const [i, rgb] of axes.entries())
      expect(frames[2 + i].actual.slice(0, 3)).toEqual(rgb);
    expect(frames[0].actual).not.toEqual(frames[1].actual);
  });
  test("texture blur spans derivative-selected mips like r187", async ({
    page,
  }, info) => {
    await loadProbe(page, "texel-load-page.ts", "[data-texel-load='ready']");
    const frames = await page.evaluate(
      (gpu) => window.texelLoadProbe(gpu, "2d", false, undefined, "blur"),
      info.project.name === "webgpu",
    );
    for (const frame of frames) expect(frame.actual).toEqual(frame.expected);
    expect(frames[0].actual).not.toEqual(frames[1].actual);
    expect(frames[1].actual).not.toEqual(frames[2].actual);
  });

  for (const channel of [undefined, 2] as const)
    test(
      "typed texel offset matches r187 " +
        (channel === undefined ? "explicit mip" : "gather"),
      async ({ page }, info) => {
        await loadProbe(
          page,
          "texel-load-page.ts",
          "[data-texel-load='ready']",
        );
        const frames = await page.evaluate(
          ({ gpu, channel }) =>
            window.texelLoadProbe(gpu, "2d", false, channel, "offset"),
          { gpu: info.project.name === "webgpu", channel },
        );
        for (const frame of frames)
          expect(frame.actual).toEqual(frame.expected);
        expect(frames[0].actual).not.toEqual(frames[1].actual);
      },
    );
}
