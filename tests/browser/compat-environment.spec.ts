import { expect, test } from "@playwright/test";
import { loadProbe } from "./fixtures/cube-background-check.js";

test("renders independent cube and panorama backgrounds and reflected lighting", async ({
  page,
}) => {
  await loadProbe(
    page,
    "compat-environment-page.ts",
    "[data-compat-environment=ready]",
  );
  const colors = await page.evaluate(() =>
    window.probeCompatibilityEnvironment(),
  );
  expect(colors.error).toBe(0);
  expect(colors.forward).toEqual([0, 255, 255]);
  expect(colors.left).toEqual([255, 0, 0]);
  expect(colors.reversed).toEqual([255, 0, 255]);
  expect(colors.panorama).toEqual([0, 255, 0]);
  expect(colors.metal[0]).toBeGreaterThan(100);
  expect(colors.metal[1]).toBeLessThan(10);
  expect(colors.metal[2]).toBeGreaterThan(100);
  expect(colors.dark).toEqual([0, 0, 0]);
  expect(colors.green[0]).toBeLessThan(10);
  expect(colors.green[1]).toBeGreaterThan(100);
  expect(colors.green[2]).toBeLessThan(10);
});

import { registerPmremProbe } from "./fixtures/compat-pmrem-check.js";
registerPmremProbe(false);
