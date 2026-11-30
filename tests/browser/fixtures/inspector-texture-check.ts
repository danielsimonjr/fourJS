import { fileURLToPath } from "node:url";
import { build } from "vite";
import { test, expect } from "@playwright/test";
export function registerTextureInspectorTest() {
  test("texture inspector previews match the r187 Viewer quad and update from live render targets", async ({
    page,
  }, testInfo) => {
    const webgpu = testInfo.project.name === "webgpu";
    await page.route("http://localhost/inspector", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: '<section id="native"></section>',
      }),
    );
    await page.goto("http://localhost/inspector");
    if (webgpu)
      test.skip(
        !(await page.evaluate(
          async () => !!(await navigator.gpu?.requestAdapter()),
        )),
        "No WebGPU adapter",
      );
    const bundle = await build({
      logLevel: "error",
      build: {
        write: false,
        minify: false,
        lib: {
          entry: fileURLToPath(
            new URL("./inspector-textures.mjs", import.meta.url),
          ),
          formats: ["iife"],
          name: "textureInspectorFixture",
        },
      },
    });
    const result = Array.isArray(bundle) ? bundle[0] : bundle;
    if (!("output" in result)) throw Error("Missing texture inspector fixture");

    for (const chunk of result.output)
      if (chunk.type === "chunk")
        await page.addScriptTag({ content: chunk.code });
    const pixels = () =>
      page.evaluate(() =>
        (
          window as unknown as { textureInspection: { pixels: () => number[] } }
        ).textureInspection.pixels(),
      );
    const [reference, firstPass] = await page.evaluate(async (backend) => {
      const api = window as unknown as {
        startTextureInspector: (useGpu: boolean) => Promise<void>;
        textureInspection: { reference: number[]; firstPass: unknown };
      };
      await api.startTextureInspector(backend);
      return [
        api.textureInspection.reference,
        api.textureInspection.firstPass,
      ] as const;
    }, webgpu);
    expect(firstPass).toEqual({
      method: "preview",
      drawCalls: 1,
      instances: 1,
      triangles: 2,
    });
    const original = await pixels();
    expect(
      Math.max(...original.map((v, i) => Math.abs(v - reference[i]))),
    ).toBeLessThanOrEqual(2);
    expect(original[3]).toBe(0);
    expect(original[4 * (8 * 16 + 8) + 3]).toBe(255);
    await page
      .getByRole("combobox", { name: "Texture" })
      .selectOption("Scene / Color");
    await expect(page.locator("output")).toHaveText("3 × 3");
    expect((await pixels()).slice(0, 4)).toEqual([0, 255, 0, 255]);
    await page.evaluate(() =>
      (
        window as unknown as {
          textureInspection: { change: () => Promise<void> };
        }
      ).textureInspection.change(),
    );
    expect((await pixels()).slice(0, 4)).toEqual([0, 0, 255, 255]);
    await page.evaluate(() =>
      (
        window as unknown as {
          textureInspection: { remove: () => Promise<void> };
        }
      ).textureInspection.remove(),
    );
    expect(await pixels()).toEqual(original);
    await page.evaluate(() =>
      (
        window as unknown as { textureInspection: { dispose: () => void } }
      ).textureInspection.dispose(),
    );
    await expect(page.locator("#native canvas")).toHaveCount(0);
  });
}
