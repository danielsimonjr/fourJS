import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { build } from "vite";

test("compatibility controls transfer keyboard, drag and pointer-lock ownership", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const bundle = await build({
    logLevel: "error",
    build: {
      write: false,
      lib: {
        entry: fileURLToPath(
          new URL("./fixtures/compat-navigation-page.ts", import.meta.url),
        ),
        formats: ["iife"],
        name: "controls",
      },
    },
  });
  const output = Array.isArray(bundle) ? bundle[0] : bundle;
  if (!("output" in output)) throw new Error("Missing navigation fixture.");
  await page.setContent(
    '<canvas style="position:absolute;left:20px;top:30px;width:200px;height:100px;touch-action:pan-y"></canvas>',
  );
  for (const chunk of output.output)
    if (chunk.type === "chunk")
      await page.addScriptTag({ content: chunk.code });
  const frame = (dt = 0) =>
    page.evaluate((t) => window.navigationProbe.frame(t), dt);
  await page.keyboard.down("w");
  expect((await frame(0.5)).position).toEqual([0, 0, -0.5]);
  await page.keyboard.up("w");
  await page.mouse.move(120, 80);
  await page.mouse.down();
  await page.mouse.move(170, 100);
  const flight = await frame(0.25);
  expect(flight.captured).toBe(true);
  expect(flight.direction[0]).toBeGreaterThan(0);
  await page.evaluate(() => window.navigationProbe.startWalking());
  expect((await frame()).captured).toBe(false);
  await page.mouse.up();
  await page.keyboard.down("d");
  expect((await frame(0.5)).position[0]).toBeCloseTo(0.5);
  await page.keyboard.up("d");
  await page.mouse.down();
  await page.mouse.move(130, 60);
  const walking = await frame(0.5);
  expect(walking.position[2]).toBeCloseTo(-0.5);
  expect(walking.direction[0]).toBeLessThan(0);
  await page.mouse.up();
  await page.evaluate(() => window.navigationProbe.startLock());
  expect((await frame()).touch).toBe("pan-y");
  await page.locator("canvas").click();
  const events = () => page.evaluate(() => window.navigationProbe.events);
  await expect.poll(events).toContain("lock");
  const locked = await frame();
  expect(locked.locked).toBe(true);
  await page.mouse.move(144, 98);
  await page.mouse.move(176, 117);
  await expect.poll(events).toContain("change");
  expect((await frame()).direction).not.toEqual(locked.direction);
  await page.evaluate(() => window.navigationProbe.dispose());
  await expect
    .poll(() => page.evaluate(() => document.pointerLockElement === null))
    .toBe(true);
  expect(await events()).toContain("unlock");
  expect(errors).toEqual([]);
});
