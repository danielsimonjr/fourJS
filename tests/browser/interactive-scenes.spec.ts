import { expect, test } from "@playwright/test";

// Keep the two ranges separate because Periapsis uses port 4201.
const existing = [
  "Nested orbits",
  "Trefoil knot",
  "Porcelain wave",
  "Orbital planes",
  "Spring ripple",
  "Elastic tower",
  "Pinwheel",
  "Ripple grid",
  "Crystal shell",
  "Terrain atlas",
  "Convex lantern",
  "Spline ribbon",
  "Color loom",
  "Prism lights",
  "Scatter garden",
];
const additions = [
  "Enamel vase",
  "Tide surface",
  "Phase tracer",
  "Neon type",
  "Spiral galaxy",
  "Golden spiral",
];
for (const [port, title] of [
  ...existing.map((title, i) => [4186 + i, title] as const),
  ...additions.map((title, i) => [4202 + i, title] as const),
]) {
  test(title + " responds to input while paused", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 640, height: 520 });
    await page.goto("http://localhost:" + String(port));
    await expect(page.locator("h1")).toHaveText(title);
    await expect(page.getByRole("button", { name: "Play" })).toBeVisible();
    const canvas = page.locator("canvas");
    const before = await canvas.screenshot();
    expect(before.length).toBeGreaterThan(2500);
    await page.getByRole("slider").press("End");
    await expect
      .poll(async () => before.equals(await canvas.screenshot()))
      .toBe(false);
    await page.getByRole("button", { name: "Reset" }).click();
    await expect(page.getByRole("slider")).toHaveValue("50");
    await page.setViewportSize({ width: 375, height: 750 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(375);
    expect(errors).toEqual([]);
  });
}
