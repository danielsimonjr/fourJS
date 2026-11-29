import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { build } from "vite";

/** Checks the actual pixels produced by each GPU backend's cube-map pass. */
export function registerCubeBackgroundTest(): void {
  test("cube backgrounds follow each camera's direction behind foreground geometry", async ({
    page,
  }, info) => {
    const result = await build({
      logLevel: "error",
      build: {
        write: false,
        target: "es2022",
        lib: {
          entry: fileURLToPath(
            new URL("cube-background-page.ts", import.meta.url),
          ),
          formats: ["es"],
        },
      },
    });
    const output = Array.isArray(result) ? result[0] : result;
    if (!("output" in output))
      throw new Error("Missing cube-background fixture bundle");
    await page.goto("http://localhost:4173/");
    await page.setContent("<!doctype html><body></body>");
    await page.addScriptTag({
      type: "module",
      content: output.output
        .filter((c) => c.type === "chunk")
        .map((c) => c.code)
        .join("\n"),
    });
    await page.waitForSelector("[data-cube-probe='ready']", {
      state: "attached",
    });
    const samples = await page.evaluate(
      (backend) =>
        window.fourCubeBackgroundProbe!(backend as "webgl" | "webgpu"),
      info.project.name === "webgpu" ? "webgpu" : "webgl",
    );
    const blue = [0, 0, 255, 255],
      red = [255, 0, 0, 255],
      white = [255, 255, 255, 255],
      black = [0, 0, 0, 255];
    expect(samples).toEqual([
      blue,
      white,
      red,
      blue,
      blue,
      red,
      black,
      black,
      black,
    ]);
  });
}
