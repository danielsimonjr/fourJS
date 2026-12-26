import { expect, test } from "@playwright/test";
import { loadProbe } from "./fixtures/cube-background-check.js";

test("collects and restores 512 levels in a window and a dedicated worker", async ({
  page,
}) => {
  await loadProbe(page, "scene-depth-page.ts", "[data-scene-depth]");
  const raw = await page.locator("body").getAttribute("data-scene-depth");
  const expected = { levels: 512, direct: [511], interpolated: [511] };
  const snapshot = { original: expected, text: expected, binary: expected };
  const ui = {
    levels: 512,
    size: [32, 16],
    pickable: true,
    focused: true,
    selected: true,
  };
  expect(JSON.parse(raw ?? "null")).toEqual({
    window: { ...snapshot, ui: { ...ui, mirrored: [false, true, false] } },
    worker: { ...snapshot, ui: { ...ui, mirrored: null } },
  });
});
