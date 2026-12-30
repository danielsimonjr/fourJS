import { expect, test } from "@playwright/test";

test("installs the editor shell, opens a project offline and still exports", async ({
  page,
  context,
}) => {
  const url = "http://localhost:4211/";
  await page.goto(url);
  await page.waitForSelector("body[data-ready=true]");
  const manifest = await page.evaluate(async () => {
    const link = document.querySelector<HTMLLinkElement>(
      'link[rel="manifest"]',
    );
    if (!link) throw Error("Missing editor manifest");
    return (await fetch(link.href)).json() as Promise<unknown>;
  });
  // Derive the app ID from start_url. Explicit IDs resolve from the origin.
  expect(manifest).not.toHaveProperty("id");
  expect(manifest).toMatchObject({
    name: "fourJS Editor",
    scope: "./",
    start_url: "./",
    display: "standalone",
  });
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const scope = await page.evaluate(
    async () => (await navigator.serviceWorker.ready).scope,
  );
  expect(scope).toBe(url);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const command = (name: string) =>
    page.getByRole("menuitem", { name, exact: true });
  await page.waitForFunction(
    async () =>
      (await navigator.serviceWorker.ready).active?.state === "activated",
  );
  // Simulate the browser's one-shot install prompt in this temporary profile.
  await page.evaluate(() => {
    const event = new Event("beforeinstallprompt", { cancelable: true });
    Object.assign(event, {
      prompt() {
        document.body.dataset.prompted = "yes";
      },
    });
    window.dispatchEvent(event);
  });
  await button("File").click();
  await expect(command("Available offline")).toBeDisabled();
  await command("Install fourJS Editor…").click();
  await expect(page.locator("body")).toHaveAttribute("data-prompted", "yes");
  await button("File").click();
  await expect(command("Install fourJS Editor…")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await button("Add").click();
  await command("Sphere").click();
  await expect(button("Sphere")).toBeVisible();

  await context.setOffline(true);
  const response = await page.goto(url + "?launch=offline");
  expect(response?.fromServiceWorker()).toBe(true);
  await page.waitForSelector("body[data-ready=true]");
  await expect(button("Sphere")).toBeVisible();
  expect(
    await page.evaluate(() =>
      fetch("private-scene.json").then(
        () => true,
        () => false,
      ),
    ),
  ).toBe(false);
  await button("Export").click();
  const download = page.waitForEvent("download");
  await command("Website (.zip)").click();
  const site = await download;
  expect(site.suggestedFilename()).toMatch(/\.zip$/);
  expect(await site.failure()).toBeNull();
  await page.getByRole("tab", { name: "Settings" }).click();
  await page.getByLabel("Language", { exact: true }).selectOption("fr");
  await button("Fichier").click();
  await expect(command("Disponible hors connexion")).toBeDisabled();
});
