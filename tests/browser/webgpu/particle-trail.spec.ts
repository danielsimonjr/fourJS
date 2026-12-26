import { expect, test } from "@playwright/test";
import { loadProbe } from "../fixtures/cube-background-check.js";
test("device trails follow CPU sampling, rollover, compaction and respawn", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" || m.text().includes("validation error"))
      errors.push(m.text());
  });
  // The standalone fixture serves only its HTML and JS. Supply Chromium's
  // automatic icon request so every real probe error stays observable.
  await page.route("**/favicon.ico", (route) =>
    route.fulfill({ status: 200, contentType: "image/x-icon", body: "" }),
  );
  await loadProbe(
    page,
    "particle-trail-page.mjs",
    "[data-particle-trails=ready]",
  );
  const result = await page.evaluate(() =>
    (
      window as unknown as {
        probeTrails(): Promise<{
          cpu: number[];
          gpu: number[];
          reset: number[];
          samples: number[];
        }>;
      }
    ).probeTrails(),
  );
  expect(errors).toEqual([]);
  expect(result.cpu).toEqual([2, 3, 0, 0.5, 0, 0, 1, 0, 0, 0, 0]);
  expect(result.gpu).toEqual(result.cpu);
  expect(result.reset).toEqual([1, 1, 0, -1, 0]);
  // Samples at y = 7.5/32 and 23.5/32 of a unit ribbon. The first half
  // covers a 5.5 pixel offset but the second half tapers below that.
  expect(result.samples).toEqual([60, 187, 60, 0, 0]);
});
