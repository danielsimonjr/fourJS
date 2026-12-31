import { fileURLToPath } from "node:url";
import { test, expect } from "@playwright/test";
import { build } from "vite";

test("trackball, arcball and drag share an offset viewport and release captured pointers", async ({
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
          new URL("./fixtures/compat-gestures-page.ts", import.meta.url),
        ),
        formats: ["iife"],
        name: "gestures",
      },
    },
  });
  const output = Array.isArray(bundle) ? bundle[0] : bundle;
  if (!("output" in output)) throw new Error("Missing gesture fixture.");
  await page.setContent(
    '<canvas style="position:absolute;left:30px;top:20px;width:240px;height:160px;cursor:crosshair;touch-action:pan-y"></canvas>',
  );
  for (const chunk of output.output)
    if (chunk.type === "chunk")
      await page.addScriptTag({ content: chunk.code });
  const frame = () => page.evaluate(() => window.gestureProbe.frame());
  await page.mouse.move(150, 100);
  await page.keyboard.down("d");
  await page.mouse.down();
  await page.mouse.move(174, 100);
  const pan = await frame();
  expect(pan.captured).toBe(true);
  expect(pan.target[0]).toBeCloseTo(-0.15);
  expect(pan.position[0]).toBeCloseTo(pan.target[0]);
  await page.mouse.up();
  await page.keyboard.up("d");
  expect((await frame()).events).toEqual(["start", "change", "end"]);
  await page.mouse.down();
  await page.mouse.move(184, 122);
  expect((await frame()).position[1]).not.toBe(0);
  await page.evaluate(() => window.gestureProbe.arc());
  expect((await frame()).captured).toBe(false);
  await page.mouse.up();
  await page.mouse.move(150, 100);
  await page.mouse.wheel(0, -125);
  await expect.poll(async () => (await frame()).zoom).toBeCloseTo(1.1);
  expect((await frame()).events).toEqual(["start", "change", "end"]);
  await page.mouse.dblclick(150, 100);
  expect((await frame()).target[2]).toBeCloseTo(0.5);
  await page.evaluate(() => window.gestureProbe.drag());
  expect((await frame()).children).toBe(1);
  await page.mouse.move(151, 100);
  expect((await frame()).cursor).toBe("pointer");
  await page.mouse.down();
  await page.mouse.move(175, 108);
  const translated = await frame();
  expect(translated.object[0]).toBeCloseTo(0.6);
  expect(translated.object[1]).toBeCloseTo(-0.2);
  expect(translated.captured).toBe(true);
  expect(translated.events).toEqual(["hoveron", "dragstart", "drag"]);
  await page.evaluate(() => window.gestureProbe.dispose());
  const end = await frame();
  expect(end.captured).toBe(false);
  expect(end.touch).toBe("pan-y");
  expect(end.cursor).toBe("crosshair");
  expect(end.events.at(-1)).toBe("dragend");
  await page.mouse.move(230, 155);
  await page.mouse.up();
  expect((await frame()).object).toEqual(end.object);
  expect(errors).toEqual([]);
});
