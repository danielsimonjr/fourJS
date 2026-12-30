import { expect, test } from "@playwright/test";

test("Skyreef flies through the city, calls an aurora and exports the migration chart", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(r.url());
  });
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
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(60_000);
  await page.goto("http://localhost:4209/");
  await expect(page.locator("body")).toHaveAttribute("data-ready", "true", {
    timeout: 30000,
  });
  const sky = page.locator("#sky");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const frame = () =>
    page.screenshot({ clip: { x: 260, y: 120, width: 380, height: 300 } });
  await expect(button("Play")).toBeVisible();
  const calm = await frame();
  expect(calm.length).toBeGreaterThan(15000);
  await button("Call aurora").click();
  await expect(button("Calm skies")).toHaveAttribute("aria-pressed", "true");
  expect(calm.equals(await frame())).toBe(false);
  await button("Citadel").click();
  const city = await frame();
  await sky.press("3");
  await expect(button("Manta 3")).toHaveAttribute("aria-pressed", "true");
  expect(city.equals(await frame())).toBe(false);
  await button("Flyby").click();
  await sky.press("Space");
  // Drive six flyby frames even when software rendering stalls between paints.
  await page.clock.runFor(96);
  await expect(page.locator("#elapsed")).toHaveText("0.1 s");
  await button("Pause").click();
  const flyby = page.getByRole("slider", { name: "Flyby" });
  await flyby.fill("36");
  await expect(flyby).toHaveValue("36");
  await expect(page.locator("#elapsed")).toHaveText("36.0 s");
  await flyby.fill("9");
  await expect(page.locator("#elapsed")).toHaveText("9.0 s");
  await button("Flight log").click();
  await expect(page.locator("#stats")).toContainText(
    /WebGL 2 . PhysJS . [1-9]/,
  );
  await page.getByLabel("Bloom").uncheck();
  const save = page.waitForEvent("download");
  await button("Save SVG ↓").click();
  const file = await save;
  expect(file.suggestedFilename()).toBe("skyreef-radar.svg");
  expect(await file.failure()).toBeNull();
  await button("Flight log").click();
  await button("Orbit").click();
  await page.setViewportSize({ width: 360, height: 740 });
  await expect(button("Manta")).toBeInViewport();
  await expect(button("Calm skies")).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    360,
  );
  expect(errors).toEqual([]);
});
