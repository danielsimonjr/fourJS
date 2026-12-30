import { test, expect } from "@playwright/test";

test("Rockefeller Center lights up above the rink and supports a quiet mobile view", async ({
  page,
}) => {
  // On a shared software renderer the five full-scene captures and resize
  // passes can exceed two minutes even when each interaction succeeds.
  test.slow(
    process.env["RUNNER_ENVIRONMENT"] === "self-hosted",
    "Concurrent SwiftShader jobs share CPU time for the rink and garden renders.",
  );
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error" || /draws are skipped|\[fourJS\]/.test(m.text()))
      errors.push(m.text());
  });
  await page.setViewportSize({ width: 900, height: 600 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("http://localhost:4210/");
  await expect(page.locator("body")).toHaveAttribute("data-ready", "true", {
    timeout: 30000,
  });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const frame = () =>
    page.screenshot({ clip: { x: 340, y: 150, width: 220, height: 250 } });
  await expect(button("Play")).toBeVisible();
  const lights = await frame();
  expect(lights.length).toBeGreaterThan(18000);
  await button("Tree lights").click();
  await expect(button("Tree lights")).toHaveAttribute("aria-pressed", "false");
  expect(lights.equals(await frame())).toBe(false);
  await button("Tree lights").click();
  await button("Rink").click();
  await expect(button("Rink")).toHaveAttribute("aria-pressed", "true");
  expect(lights.equals(await frame())).toBe(false);
  await button("Garden").click();
  await expect(button("Garden")).toHaveAttribute("aria-pressed", "true");
  // The garden skips the reflection pass. On resize the ice material allocates
  // its texture while the scene is already drawing into a multisample target.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(
    () => document.querySelector("canvas")?.width === 390,
  );
  const garden = () =>
    page.screenshot({ clip: { x: 100, y: 200, width: 190, height: 345 } });
  const resized = await garden();
  await button("Garden").click();
  expect(resized.equals(await garden())).toBe(true);
  await button("Star").click();
  await button("Snow").click();
  await expect(button("Snow")).toHaveAttribute("aria-pressed", "false");
  await page.setViewportSize({ width: 360, height: 740 });
  await button("Plaza").click();
  await expect(button("Tree lights")).toBeInViewport();
  await expect(button("Star")).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    360,
  );
  await button("Play").click();
  await button("Pause").click();
  expect(errors).toEqual([]);
});
