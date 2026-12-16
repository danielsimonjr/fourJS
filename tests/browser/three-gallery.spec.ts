import { expect, test } from "@playwright/test";

test("all nine studies render, change with input and support deep links", async ({
  page,
}) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  await page.setViewportSize({ width: 900, height: 600 });
  await page.goto("http://localhost:4186");
  const links = page.locator("nav a");
  await expect(links).toHaveCount(9);
  if (await page.getByRole("button", { name: "Pause" }).count())
    await page.getByRole("button", { name: "Pause" }).click();
  const canvas = page.locator("canvas");
  for (const link of await links.all()) {
    await link.click();
    await expect(page.locator("h1")).toHaveText(await link.innerText());
    const before = await canvas.screenshot();
    expect(before.length).toBeGreaterThan(6000);
    await page.getByRole("slider").press("End");
    await expect
      .poll(async () => before.equals(await canvas.screenshot()))
      .toBe(false);
  }
  const title = await page.locator("h1").innerText();
  await page.reload();
  await expect(page.locator("h1")).toHaveText(title);
  await page.getByRole("searchbox").fill(title);
  await expect(page.locator("nav a:visible")).toHaveCount(1);
  await page.setViewportSize({ width: 375, height: 750 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
  expect(errors).toEqual([]);
});
