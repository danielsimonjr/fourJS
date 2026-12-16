import { expect, test } from "@playwright/test";

test("Periapsis renders a working flight console and exports its live chart", async ({
  page,
}) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on("response", (response) => {
    if (response.status() >= 400) errors.push(response.url());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (
      m.type() === "error" ||
      /draws are skipped|\[fourJS\]|Failed to load AssemblyScript/.test(
        m.text(),
      )
    )
      errors.push(m.text());
  });
  await page.setViewportSize({ width: 900, height: 600 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("http://localhost:4201");
  await expect(page.locator("body")).toHaveAttribute("data-ready", "true", {
    timeout: 30000,
  });
  const stage = page.locator("#space");
  const before = await stage.screenshot();
  expect(before.length).toBeGreaterThan(45000);
  // At the fixed initial pose the first ship projects to (511, 309).
  await stage.click({ position: { x: 511, y: 309 } });
  await expect(page.locator("#mode")).toHaveText("Freighter 01");
  expect(before.equals(await stage.screenshot())).toBe(false);
  await stage.press("4");
  await expect(page.locator("#mode")).toHaveText("Freighter 04");
  await page.getByRole("button", { name: "Survey" }).click();
  await expect
    .poll(async () => before.equals(await stage.screenshot()))
    .toBe(false);
  await page.getByRole("button", { name: "Fly through" }).click();
  await expect(page.locator("#clock")).not.toHaveText("00:00.0");
  await page.getByRole("button", { name: "Pause" }).click();
  const scrubber = page.getByRole("slider", { name: "Flight path" });
  const start = await stage.screenshot();
  await scrubber.fill("5.25");
  expect(start.equals(await stage.screenshot())).toBe(false);
  await page.getByRole("button", { name: "Pulse" }).click();
  await page.getByRole("button", { name: "Instruments" }).click();
  await expect(page.locator("#draws")).toHaveText(/[1-9]/);
  const save = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export SVG" }).click();
  const download = await save;
  expect(download.suggestedFilename()).toBe("periapsis-radar.svg");
  expect(await download.failure()).toBeNull();
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(page.locator("#clock")).toHaveText("00:00.0");
  await page.setViewportSize({ width: 375, height: 750 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
  await page.getByRole("combobox", { name: "Follow ship" }).selectOption("1");
  await expect(page.locator("#mode")).toHaveText("Freighter 02");
  await expect(page.locator("#panel")).toBeHidden();
  await page.getByRole("button", { name: "Orbit" }).click();
  await expect(page.locator("#mode")).toHaveText("Station orbit");
  expect(errors).toEqual([]);
});
