import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("surface changes update the viewport and survive material copy, paste and export", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1100, height: 720 });
  await page.goto("http://localhost:4211/");
  await expect(page.locator("body")).toHaveAttribute("data-ready", "true", {
    timeout: 30000,
  });
  const panel = page
    .locator("details")
    .filter({ has: page.getByText("Advanced material", { exact: true }) })
    .last();
  await panel.getByText("Advanced material", { exact: true }).click();
  const field = (name: string) => panel.getByLabel(name, { exact: true });
  const press = (name: string) =>
    panel.getByRole("button", { name, exact: true }).click();
  const canvas = page.locator("canvas").first();
  const color = await canvas.screenshot();
  await field("Type").selectOption("normal");
  await expect
    .poll(async () => !(await canvas.screenshot()).equals(color), {
      timeout: 30000,
    })
    .toBe(true);
  await field("Type").selectOption("physical");
  await panel.getByText("Physical properties", { exact: true }).click();
  await field("Clearcoat").fill("0.67");
  await field("Clearcoat").press("Enter");
  await field("Wireframe").check();
  await press("Copy");
  await press("New");
  await expect(field("Wireframe")).not.toBeChecked();
  await press("Paste");
  await expect(field("Type")).toHaveValue("physical");
  await expect(field("Wireframe")).toBeChecked();
  const pending = page.waitForEvent("download");
  await press("Export JSON");
  const data: unknown = JSON.parse(
    await readFile(await (await pending).path(), "utf8"),
  );
  expect(data).toMatchObject({
    format: "fourJS.material",
    material: "physical",
    wireframe: true,
    surface: { clearcoat: 0.67 },
  });
  expect(errors).toEqual([]);
});

test("loads a local Radiance background and changes environment lighting and display settings", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (event) => {
    if (event.text().includes("GL_INVALID_")) errors.push(event.text());
  });
  await page.setViewportSize({ width: 1100, height: 720 });
  await page.goto("http://localhost:4211/");
  await expect(page.locator("body")).toHaveAttribute("data-ready", "true", {
    timeout: 30000,
  });
  await page.locator("#tabs").getByText("Project", { exact: true }).click();
  const field = (label: string) =>
    page.locator("#project").getByLabel(label, { exact: true });
  const canvas = page.locator("canvas").first();
  await field("Background type").selectOption("equirectangular");
  const before = await canvas.screenshot();
  const buffer = Buffer.concat([
    Buffer.from("#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 1 +X 2\n"),
    Buffer.from([20, 196, 150, 128, 182, 46, 82, 129]),
  ]);
  await field("Backdrop file").setInputFiles({
    name: "panorama.hdr",
    mimeType: "image/vnd.radiance",
    buffer,
  });
  await expect(field("Color space")).toHaveValue("linear", { timeout: 15000 });
  await expect
    .poll(async () => !(await canvas.screenshot()).equals(before), {
      timeout: 30000,
    })
    .toBe(true);
  await field("Environment").selectOption("background");
  await field("Rotation (°)").fill("120");
  await field("Rotation (°)").press("Enter");
  await field("Tone mapping").selectOption("agx");
  await field("Shadow size").selectOption("512");
  await expect(field("Rotation (°)")).toHaveValue("120");
  await expect(field("Tone mapping")).toHaveValue("agx");
  await expect(field("Shadow size")).toHaveValue("512");
  expect(errors).toEqual([]);
});

test("checks node graphs before applying them and keeps the material through a renderer restart", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1100, height: 720 });
  await page.goto("http://localhost:4211/");
  await expect(page.locator("body")).toHaveAttribute("data-ready", "true", {
    timeout: 30000,
  });
  const section = page
    .locator("details")
    .filter({ has: page.getByText("Advanced material", { exact: true }) })
    .last();
  await section.getByText("Advanced material", { exact: true }).click();
  await section.getByLabel("Type", { exact: true }).selectOption("node");
  const edit = section.getByRole("button", { name: "Edit shader graph…" });
  await edit.click();
  const dialog = page.getByRole("dialog", { name: "Node material" });
  const graph = dialog.getByLabel("Shader graph JSON");
  await graph.fill('{"domain":"surface","color":0,"nodes":[]}');
  await dialog.getByRole("button", { name: "Apply graph" }).click();
  await expect(dialog.getByRole("status")).toContainText("128 nodes");
  await dialog.getByLabel("Preset").selectOption("Bands");
  await dialog.getByRole("button", { name: "Validate" }).click();
  await expect(dialog.getByRole("status")).toContainText("Valid surface graph");
  await dialog.getByRole("button", { name: "Apply graph" }).click();
  await page.getByRole("tab", { name: "Project" }).click();
  const settings = page.locator("#project");
  const aa = settings.getByLabel("Antialias", { exact: true });
  await aa.uncheck();
  await expect(aa).toBeEnabled({ timeout: 30000 });
  await expect(aa).not.toBeChecked();
  await expect(page.locator("canvas")).toHaveCount(1);
  await expect(settings.getByLabel("Renderer", { exact: true })).toHaveValue(
    "webgl",
  );
  await page.getByRole("tab", { name: "Scene" }).click();
  await edit.click();
  await expect(graph).toHaveValue(/"op":"sin"/);
  expect(errors).toEqual([]);
});

test("reuses an image in a second material without replacing its other properties", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1160, height: 840 });
  await page.goto("http://localhost:4211/");
  await expect(page.locator("body")).toHaveAttribute("data-ready", "true", {
    timeout: 30000,
  });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  const menu = (name: string) =>
    page.getByRole("menuitem", { name, exact: true }).click();
  await button("Add");
  await menu("Sphere");
  const image = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 8;
    canvas.getContext("2d")!.fillRect(0, 0, 8, 8);
    return canvas.toDataURL();
  });
  await page.getByLabel("Color map file", { exact: true }).setInputFiles({
    name: "map.png",
    mimeType: "image/png",
    buffer: Buffer.from(image.split(",")[1], "base64"),
  });
  await expect(page.getByAltText("Color map", { exact: true })).toHaveCount(1);
  await button("Add");
  await menu("Box");
  await page.getByRole("tab", { name: "Project" }).click();
  await page
    .locator("#project")
    .getByText("Resources", { exact: true })
    .click();
  await expect(page.getByText("8 × 8", { exact: true })).toBeVisible();
  await page
    .getByLabel("Destination", { exact: true })
    .selectOption("roughness");
  await button("Assign texture");
  const file = page.waitForEvent("download");
  await button("File");
  await menu("Save project");
  const project = JSON.parse(
    await readFile(await (await file).path(), "utf8"),
  ) as {
    items: {
      kind: string;
      texture?: string;
      surface?: { maps?: { roughness?: string } };
    }[];
  };
  const sphere = project.items.find((item) => item.kind === "Sphere");
  const box = project.items.find((item) => item.kind === "Box");
  expect(sphere?.texture).toMatch(/^data:image/);
  expect(box?.surface?.maps?.roughness).toBe(sphere?.texture);
  expect(box?.texture).toBeUndefined();
});
