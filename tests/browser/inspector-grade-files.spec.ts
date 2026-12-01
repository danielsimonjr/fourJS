import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { loadProbe } from "./fixtures/cube-background-check.js";

test("exports CUBE and PNG files, round-trips every texel and downloads each from the inspector", async ({
  page,
}) => {
  await loadProbe(
    page,
    "inspector-grade-files.mjs",
    "[data-grade-files='ready']",
  );
  const comparison = await page.evaluate(() =>
    (
      window as unknown as {
        compareGradeFiles(): Promise<{
          sameCube: boolean;
          title: string;
          image: [number, number, string];
          sameStrip: boolean;
          imported: boolean;
          defaultCube: string;
          pngBytes: number[];
        }>;
      }
    ).compareGradeFiles(),
  );
  expect(comparison.sameCube).toBe(true);
  expect(comparison.title).toBe("Mixed grade");
  expect(comparison.image).toEqual([25, 5, "image/png"]);
  expect(comparison.sameStrip).toBe(true);
  expect(comparison.imported).toBe(true);
  for (const format of ["cube", "png"]) {
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      page
        .getByRole("button", { name: "Save " + format.toUpperCase() })
        .click(),
    ]);
    expect(file.suggestedFilename()).toBe("Color Grade_5x5." + format);
    const path = await file.path();
    expect(path).toBeTruthy();
    const bytes = await readFile(path);
    if (format === "cube")
      expect(bytes.toString("utf8")).toBe(comparison.defaultCube);
    else expect(Array.from(bytes)).toEqual(comparison.pngBytes);
  }
  const [project] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Save grade project" }).click(),
  ]);
  expect(project.suggestedFilename()).toBe("Color Grade_5x5.json");
  const bytes = await readFile(await project.path());
  const read = () =>
    page.evaluate(() =>
      (
        window as unknown as { savedGradeProject(): string }
      ).savedGradeProject(),
    );
  expect(bytes.toString()).toBe(await read());
  await page.getByRole("button", { name: "Reset grade", exact: true }).click();
  expect(await read()).not.toBe(bytes.toString());
  await page.getByLabel("Open grade project").setInputFiles({
    name: "grade.json",
    mimeType: "application/json",
    buffer: bytes,
  });
  await expect.poll(read).toBe(bytes.toString());
});
