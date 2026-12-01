import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

export function registerImportGradeTest() {
  test("imports a CUBE file and blends its trilinear grade on both rendering paths", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "inspector-import-grade.mjs",
      "[data-cube-import='ready']",
    );
    const cube = [
      'TITLE "Swapped channels"',
      "LUT_3D_SIZE 2",
      "0.1 0.2 0.3",
      "0.7 0.1 0.8",
      "0.6 0.3 0.9",
      "0.2 0.8 0.3",
      "0.9 0.5 0.8",
      "0.4 0.5 0.1",
      "0.1 0.9 0.3",
      "0.8 0.2 0.5",
    ].join("\n");
    await page
      .getByLabel("Import CUBE")
      .setInputFiles({
        name: "graded.cube",
        mimeType: "text/plain",
        buffer: Buffer.from(cube),
      });
    const weight = page.getByRole("spinbutton", {
      name: "Mix weight",
      exact: true,
    });
    await weight.fill("0.37");
    await weight.press("Tab");
    const result = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            runCubeImport(
              gpu: boolean,
            ): Promise<{
              weight: number;
              cornerError: number;
              pixelError: number;
            }>;
          }
        ).runCubeImport(gpu),
      info.project.name === "webgpu",
    );
    expect(result.weight).toBe(0.37);
    expect(result.cornerError).toBeLessThan(0.000001);
    expect(result.pixelError).toBeLessThanOrEqual(1);
  });
}
