import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { readModelArchive } from "fourJS/assets";

const site = "http://localhost:4211/";
const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
const ready = async (page: Page) =>
  expect(page.locator("body")).toHaveAttribute("data-ready", "true", {
    timeout: 30000,
  });
async function menu(page: Page, group: string, label: string) {
  await button(page, group).click();
  await page.getByRole("menuitem", { name: label, exact: true }).click();
}
async function number(page: Page, label: string, value: string) {
  const field = page.getByLabel(label, { exact: true });
  await field.fill(value);
  await field.press("Enter");
}
async function download(page: Page, label: string) {
  const pending = page.waitForEvent("download");
  await menu(page, "Export", label);
  return readFile(await (await pending).path());
}
test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1320, height: 800 });
  await page.goto(site);
  await ready(page);
  await menu(page, "File", "New scene");
});

test("edits geometry, groups subtrees, binds a camera, and restores history", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await menu(page, "Add", "Box");
  await number(page, "Width", "2");
  await button(page, "Convert to mesh").click();
  await expect(button(page, "Compute vertex normals")).toBeVisible();
  await menu(page, "Add", "Sphere");
  await button(page, "Box").click({ modifiers: ["Control"] });
  await page.keyboard.press("Control+g");
  await expect(button(page, "Group")).toBeVisible();
  await page.keyboard.press("Control+d");
  await expect(button(page, "Group copy")).toBeVisible();
  await expect(button(page, "Sphere copy")).toBeVisible();
  await page.keyboard.press("Delete");
  await expect(button(page, "Sphere copy")).toHaveCount(0);
  await menu(page, "Add", "Perspective Camera");
  await button(page, "Look through camera").click();
  await expect(page.locator("#camera")).toContainText("Perspective Camera");
  await button(page, "Return to editor camera").click();
  await page.getByRole("tab", { name: "Settings" }).click();
  await page.getByLabel("Keep history").check();
  await page.reload();
  await ready(page);
  await expect(button(page, "Undo")).toBeEnabled();
  await button(page, "Undo").click();
  await expect(page.locator("#camera")).toContainText("Perspective Camera");
  await button(page, "Redo").click();
  await expect(page.locator("#camera")).not.toContainText("Perspective Camera");
  const savedHistory = () =>
    page.evaluate(() => localStorage.getItem("fourJS.scene-editor.v1.history"));
  expect(await savedHistory()).not.toBeNull();
  await page.getByRole("tab", { name: "Settings" }).click();
  await page.getByLabel("Autosave").uncheck();
  page.once("dialog", (dialog) => dialog.accept());
  await button(page, "Clear history").click();
  await expect(button(page, "Undo")).toBeDisabled();
  expect(await savedHistory()).toBeNull();
  expect(errors).toEqual([]);
});

test("scrubs a motion track without persisting the preview pose", async ({
  page,
}) => {
  await menu(page, "Add", "Box");
  await menu(page, "Add", "Sphere");
  await number(page, "Position X", "0");
  await button(page, "Add keyframe").click();
  await number(page, "Time in seconds", "2");
  await number(page, "Position X", "4");
  await button(page, "Add keyframe").click();
  await number(page, "Time in seconds", "1");
  await expect(page.getByLabel("Position X", { exact: true })).toHaveValue(
    "2.000",
  );
  await menu(page, "Render", "Image…");
  const render = page.getByRole("dialog", { name: "Render image" });
  await render.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByLabel("Time in seconds")).toHaveValue("1.000");
  await expect(page.getByLabel("Position X", { exact: true })).toHaveValue(
    "2.000",
  );
  await button(page, "Box").click();
  await button(page, "Sphere").click();
  await expect(page.getByLabel("Position X", { exact: true })).toHaveValue(
    "2.000",
  );
  await button(page, "Stop").click();
  await expect(page.getByLabel("Position X", { exact: true })).toHaveValue(
    "4.000",
  );
  await button(page, "Next keyframe").click();
  await expect(page.getByLabel("Time in seconds")).toHaveValue("2.000");
  await button(page, "Remove keyframe").click();
  await expect(button(page, "Remove keyframe")).toBeDisabled();
  await button(page, "Undo").click();
  await expect(button(page, "Remove keyframe")).toBeEnabled();
});

test("round trips a local Draco mesh and runs the editable web export below a nested path", async ({
  page,
}) => {
  await menu(page, "Add", "Box");
  const buffer = await download(page, "DRC (selected mesh)");
  expect(buffer.toString("ascii", 0, 5)).toBe("DRACO");
  await page.locator("#models").setInputFiles({
    name: "shape.drc",
    mimeType: "application/octet-stream",
    buffer,
  });
  await expect(page.locator("#stats")).toContainText("Objects 2", {
    timeout: 20000,
  });
  await page.getByRole("tab", { name: "Project" }).click();
  await page.getByLabel("Include editor").check();
  const zip = readModelArchive(
    new Uint8Array(await download(page, "Website (.zip)")),
  );
  expect(zip.names).toEqual(
    expect.arrayContaining([
      "index.html",
      "scene.json",
      "edit.html",
      "draco-LICENSE.txt",
    ]),
  );
  expect(zip.names).toContain("editor-manifest.json");
  for (const file of [
    "manifest.webmanifest",
    "install.js",
    "sw.js",
    "apple-touch-icon.png",
    "icon-192.png",
    "icon-512.png",
    "icon-maskable.png",
  ])
    expect(zip.names).not.toContain(file);
  const editable = new TextDecoder().decode(await zip.read("edit.html"));
  expect(editable).not.toMatch(
    /manifest\.webmanifest|install\.js|apple-touch-icon/,
  );
  const prefix = site + "nested/site/";
  const missing: string[] = [];
  await page.route("**/*", async (route) => {
    const url = route.request().url();
    const name = url.startsWith(prefix)
      ? url.slice(prefix.length) || "index.html"
      : "";
    if (!zip.names.includes(name)) {
      missing.push(url);
      await route.abort();
      return;
    }
    const ext = name.split(".").at(-1)!;
    const mime: Record<string, string> = {
      html: "text/html",
      js: "text/javascript",
      css: "text/css",
      json: "application/json",
      svg: "image/svg+xml",
      wasm: "application/wasm",
    };
    await route.fulfill({
      contentType: mime[ext] ?? "application/octet-stream",
      body: Buffer.from(await zip.read(name)),
    });
  });
  await page.goto(prefix);
  await expect(page.getByRole("status")).toHaveText("Untitled", {
    timeout: 30000,
  });
  await button(page, "Play").click();
  await expect(button(page, "Stop")).toBeVisible();
  const savedProject = () =>
    page.evaluate(() => localStorage.getItem("fourJS.scene-editor.v1"));
  const original = await savedProject();
  await page.getByRole("link", { name: "Open editor" }).click();
  await ready(page);
  await expect(page.locator("#stats")).toContainText("Objects 2");
  await expect(page.locator("#status")).toHaveText("File only");
  await page.getByRole("tab", { name: "Settings" }).click();
  await expect(page.getByLabel("Autosave")).toHaveCount(0);
  await expect(page.getByLabel("Keep history")).toHaveCount(0);
  await menu(page, "Add", "Sphere");
  await expect(page.locator("#stats")).toContainText("Objects 3");
  expect(await savedProject()).toBe(original);
  expect(missing).toEqual([]);
});

test("round trips editor resources and renders a sampled still through the scene camera", async ({
  page,
}) => {
  await menu(page, "Add", "Sphere");
  const geometry = page.waitForEvent("download");
  await button(page, "Export geometry").click();
  const data = await readFile(await (await geometry).path());
  await page.locator("#models").setInputFiles({
    name: "ball.geometry.json",
    mimeType: "application/json",
    buffer: data,
  });
  await expect(page.locator("#stats")).toContainText("Objects 2");
  const material = {
    format: "fourJS.material",
    version: 1,
    material: "standard",
    roughness: 0.5,
    metalness: 0.7,
    color: "#216dac",
  };
  await page.locator("#models").setInputFiles({
    name: "blue.material.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(material)),
  });
  await expect(page.getByLabel("Material color", { exact: true })).toHaveValue(
    "#216dac",
  );
  await button(page, "Undo").click();
  await expect(
    page.getByLabel("Material color", { exact: true }),
  ).not.toHaveValue("#216dac");
  await menu(page, "Render", "Image…");
  const dialog = page.getByRole("dialog", { name: "Render image" });
  await dialog.getByLabel("Shading").selectOption("trace");
  await dialog.getByLabel("Width").fill("96");
  await dialog.getByLabel("Height").fill("72");
  await dialog.getByLabel("Samples").fill("2");
  const output = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Render", exact: true }).click();
  const png = await readFile(await (await output).path());
  expect(png.toString("ascii", 1, 4)).toBe("PNG");
  expect(png.readUInt32BE(16)).toBe(96);
  expect(png.readUInt32BE(20)).toBe(72);
  expect(png.length).toBeGreaterThan(500);
  await expect(dialog).toHaveCount(0);
});
