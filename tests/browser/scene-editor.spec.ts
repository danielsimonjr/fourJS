import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

const site = "http://localhost:4211/";
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const menu = (page: Page, name: string) =>
  page.getByRole("menuitem", { name, exact: true });
const ready = (page: Page) =>
  expect(page.locator("body")).toHaveAttribute("data-ready", "true", {
    timeout: 30000,
  });

test("edits the rover and restores a saved scene, including mobile controls", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(site);
  await ready(page);
  await expect(button(page, "Body")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#stats")).toContainText("Objects 4");
  await button(page, "Hide Cabin").click();
  await expect(page.locator("#stats")).toContainText("Objects 3");
  await button(page, "Undo").click();
  await expect(button(page, "Hide Cabin")).toBeVisible();
  await button(page, "Add").click();
  await menu(page, "Sphere").click();
  await expect(button(page, "Move (W)")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const change = async (label: string, value: string) => {
    const input = page.getByLabel(label, { exact: true });
    await input.fill(value);
    await input.press("Enter");
  };
  await change("Object name", "Beacon");
  await change("Position X", "1.25");
  await change("Hex color", "#112233");
  await expect(page.getByLabel("Material color")).toHaveValue("#112233");
  await button(page, "Duplicate").click();
  await expect(button(page, "Beacon copy")).toBeVisible();
  await page.keyboard.press("Control+z");
  await expect(button(page, "Beacon copy")).toHaveCount(0);
  await button(page, "Redo").click();
  await button(page, "Delete").click();
  await button(page, "Lunar Rover").click();
  await change("Project name", "Moon base");
  await expect(button(page, "Moon base")).toBeVisible();
  await page.reload();
  await ready(page);
  await button(page, "Beacon").click();
  await expect(page.getByLabel("Position X")).toHaveValue("1.250");
  await expect(page.getByLabel("Material color")).toHaveValue("#112233");
  await page.getByRole("tab", { name: "Settings" }).click();
  await page.getByLabel("Show grid").uncheck();
  await expect(button(page, "Toggle grid (G)")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("tab", { name: "Scene" }).click();
  await expect(button(page, "Rotate (E)")).toBeInViewport();
  await button(page, "Menu").click();
  await menu(page, "New scene").click();
  await expect(page.locator("#stats")).toContainText("Objects 0");
  await button(page, "Add").click();
  await menu(page, "Box").click();
  await expect(button(page, "Box")).toBeInViewport();
  await button(page, "Add").click();
  await menu(page, "Sphere").click();
  await expect(page.getByLabel("Position X")).not.toHaveValue("0.000");
  expect(errors).toEqual([]);
});

test("downloads real models and images, validates projects before replacement", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1040, height: 680 });
  await page.goto(site);
  await ready(page);
  const download = async (name: string) => {
    await button(page, "Export").click();
    const pending = page.waitForEvent("download");
    await menu(page, name).click();
    return readFile(await (await pending).path());
  };
  const glb = await download("3D model (.glb)");
  expect(glb.toString("ascii", 0, 4)).toBe("glTF");
  expect(glb.readUInt32LE(8)).toBe(glb.length);
  expect(glb.length).toBeGreaterThan(10000);
  const document = JSON.parse(
    glb.toString("utf8", 20, 20 + glb.readUInt32LE(12)),
  ) as { materials: { pbrMetallicRoughness: { baseColorFactor: number[] } }[] };
  // Match the violet body paint after decoding the authored sRGB values.
  expect(
    document.materials.map((m) => m.pbrMetallicRoughness.baseColorFactor),
  ).toContainEqual([
    expect.closeTo(0.216, 3),
    expect.closeTo(0.089, 3),
    expect.closeTo(0.807, 3),
    1,
  ]);
  const png = await download("Viewport image (.png)");
  expect(png.toString("ascii", 1, 4)).toBe("PNG");
  expect(png.length).toBeGreaterThan(10000);
  const project = await download("Project (.json)");
  const open = async (buffer: Buffer) => {
    await page.locator("#file").setInputFiles({
      name: "project.json",
      mimeType: "application/json",
      buffer,
    });
  };
  await button(page, "File").click();
  await menu(page, "New scene").click();
  const bad = Buffer.from(
    project.toString().replace('"kind":"Body"', '"kind":"Unknown"'),
  );
  await open(bad);
  await expect(page.locator("#toast")).toContainText("fourJS editor project");
  await expect(page.locator("#stats")).toContainText("Objects 0");
  await open(project);
  await expect(button(page, "Body")).toBeVisible();
  await expect(page.locator("#stats")).toContainText("Objects 4");
});
