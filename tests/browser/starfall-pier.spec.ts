import { expect, test } from "@playwright/test";

test("Starfall Pier runs both rides and switches seats without losing the controls", async ({
  page,
}) => {
  // Shared SwiftShader jobs can spend over 90 s just on the ride captures.
  if (process.env["RUNNER_ENVIRONMENT"] === "self-hosted") test.slow();
  else test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error" || /draws are skipped|\[fourJS\]/.test(m.text()))
      errors.push(m.text());
  });
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(r.url());
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 960, height: 640 });
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(60_000);
  await page.goto("http://localhost:4208/");
  await expect(page.locator("body")).toHaveAttribute("data-ready", "true", {
    timeout: 30000,
  });
  const canvas = page.locator("canvas");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const park = await canvas.screenshot();
  expect(park.length).toBeGreaterThan(50000);
  await button("Coaster").click();
  const front = await canvas.screenshot();
  expect(front.equals(park)).toBe(false);
  await button("Play").click();
  // Let the ride advance without queuing extra reflection passes while
  // Playwright sends the pause command to a busy browser.
  await page.clock.fastForward(80);
  await expect(page.locator("#time")).not.toHaveText("0.0 s");
  await page.clock.fastForward(80);
  await expect(page.locator("#time")).not.toHaveText("0.1 s");
  await button("Pause").click();
  await page.getByRole("slider", { name: "Ride position" }).fill("65");
  expect(front.equals(await canvas.screenshot())).toBe(false);
  await button("Ferris wheel").click();
  await expect(button("Ferris wheel")).toHaveAttribute("aria-pressed", "true");
  const cabin = await canvas.screenshot();
  await button("Night").click();
  expect(cabin.equals(await canvas.screenshot())).toBe(false);
  await button("Reset").click();
  await expect(button("Park")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#time")).toHaveText("0.0 s");
  await page.setViewportSize({ width: 375, height: 690 });
  await expect(button("Coaster")).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
  expect(errors).toEqual([]);
});
