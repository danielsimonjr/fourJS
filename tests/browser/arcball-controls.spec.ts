import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { build } from "vite";

test("arcball picks a new scene focus and follows r187 sphere and hyperboloid orbit paths", async ({
  page,
}) => {
  const bundle = await build({
    logLevel: "error",
    build: {
      write: false,
      minify: false,
      lib: {
        entry: fileURLToPath(
          new URL("./fixtures/arcball-controls-page.ts", import.meta.url),
        ),
        formats: ["iife"],
        name: "arcball",
      },
    },
  });
  const result = Array.isArray(bundle) ? bundle[0] : bundle;
  if (!("output" in result)) throw new Error("Missing arcball fixture.");
  await page.setContent(
    '<canvas style="position:absolute;left:20px;top:30px;width:300px;height:200px"></canvas>',
  );
  for (const chunk of result.output)
    if (chunk.type === "chunk")
      await page.addScriptTag({ content: chunk.code });
  const compare = async (ortho?: boolean) => {
    const [n, r] = await page.evaluate((o) => window.arcPose(o), ortho);
    n.forEach((v, i) => expect(v, "pose component " + i).toBeCloseTo(r[i], 5));
    return n;
  };
  for (const ortho of [false, true]) {
    await compare(ortho);
    if (ortho) {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Emulation.setTouchEmulationEnabled", {
        enabled: true,
        maxTouchPoints: 2,
      });
      for (let tap = 0; tap < 2; tap++) {
        await cdp.send("Input.dispatchTouchEvent", {
          type: "touchStart",
          touchPoints: [{ x: 185, y: 128 }],
        });
        await cdp.send("Input.dispatchTouchEvent", {
          type: "touchEnd",
          touchPoints: [],
        });
      }
      await cdp.detach();
    } else await page.mouse.dblclick(185, 128);
    const focus = await compare();
    expect(focus[2]).toBeCloseTo(2);
    expect(focus[0]).toBeGreaterThan(0);
    if (!ortho) {
      await page.keyboard.down("Shift");
      await page.mouse.wheel(0, -125);
      await page.waitForFunction(
        (f) => window.arcPose()[0][11] !== f,
        focus[11],
      );
      await page.keyboard.up("Shift");
      await compare();
    }
    await page.mouse.move(170, 130);
    await page.mouse.down();
    for (const [x, y] of [
      [182, 119],
      [215, 99],
      [292, 90],
      [181, 135],
      [170, 130],
    ]) {
      await page.mouse.move(x, y);
      await compare();
    }
    await page.mouse.up();
    await page.mouse.move(269, 85);
    await page.mouse.down();
    await page.mouse.move(225, 130);
    await compare();
    await page.mouse.up();
    await page.mouse.dblclick(24, 33);
    const miss = await compare();
    expect(miss.slice(0, 3)).toEqual(focus.slice(0, 3));
  }
  await compare(false);
  await page.evaluate(() => window.arcAnimate(true));
  await page.mouse.dblclick(185, 128);
  for (const t of [0, 125, 250, 375, 500, 600]) {
    await page.evaluate((t) => window.arcTick(t), t);
    const state = await compare();
    if (t === 250) expect(state[2]).toBeCloseTo(1.75);
  }
  await page.mouse.move(170, 130);
  await page.mouse.down();
  for (const [t, x, y] of [
    [620, 178, 125],
    [640, 190, 118],
    [660, 206, 108],
  ]) {
    await page.evaluate((t) => window.arcTick(t), t);
    await page.mouse.move(x, y);
    await compare();
  }
  await page.mouse.up();
  const released = await compare();
  for (const t of [680, 700, 740, 790, 900, 1200]) {
    await page.evaluate((t) => window.arcTick(t), t);
    const current = await compare();
    if (t === 740)
      expect(current.slice(6, 10)).not.toEqual(released.slice(6, 10));
  }
});
