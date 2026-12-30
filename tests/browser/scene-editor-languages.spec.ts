import { expect, test } from "@playwright/test";

test("language preference survives redraw and reload without changing names or tools", async ({
  page,
}) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1390, height: 800 });
  await page.goto("http://localhost:4211/");
  const ready = () =>
    expect(page.locator("body")).toHaveAttribute("data-ready", "true", {
      timeout: 30000,
    });
  await ready();
  const label = page.getByLabel("Object name", { exact: true });
  await label.fill("File");
  await label.press("Enter");
  await page.getByRole("tab", { name: "Settings" }).click();
  await page.getByLabel("Language", { exact: true }).selectOption("fr");
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await expect(page.locator("#tools button").first()).toHaveAccessibleName(
    "Sélectionner (Q)",
  );
  await expect(
    page.locator("#tools button").first().locator("svg"),
  ).toHaveCount(1);
  await page.getByRole("tab", { name: "Scène" }).click();
  await expect(
    page.locator("#items").getByRole("button", { name: "File", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Nom de l’objet", { exact: true })).toHaveValue(
    "File",
  );
  await page
    .locator("nav")
    .getByRole("button", { name: "Ajouter", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Sphère", exact: true }).click();
  await expect(page.getByLabel("Nom de l’objet", { exact: true })).toHaveValue(
    "Sphere",
  );
  await page.reload();
  await ready();
  await page
    .locator("nav")
    .getByRole("button", { name: "Fichier", exact: true })
    .click();
  await expect(
    page
      .getByRole("menuitem", { name: "Enregistrer le projet" })
      .locator("kbd"),
  ).toHaveText("Ctrl S");
  await page.keyboard.press("Escape");
  await page.getByRole("tab", { name: "Réglages" }).click();
  for (const [id, label] of [
    ["fa", "پرونده"],
    ["ja", "ファイル"],
    ["zh", "文件"],
    ["ko", "파일"],
    ["en", "File"],
  ]) {
    await page.locator("#settings select").first().selectOption(id);
    await expect(page.locator("nav button").first()).toHaveText(label);
  }
  await expect(page.getByLabel("Language", { exact: true })).toHaveValue("en");
  await expect(page.locator("#tools button").first()).toHaveAttribute(
    "title",
    "Select (Q)",
  );
  expect(errors).toEqual([]);
});
