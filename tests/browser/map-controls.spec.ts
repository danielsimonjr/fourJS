import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { build } from "vite";

test("map navigation matches r187 under native mouse and touchscreen gestures", async ({
  page,
}) => {
  const bundle = await build({
    logLevel: "error",
    build: {
      write: false,
      minify: false,
      lib: {
        entry: fileURLToPath(
          new URL("./fixtures/map-controls-page.ts", import.meta.url),
        ),
        formats: ["iife"],
        name: "mapControls",
      },
    },
  });
  const result = Array.isArray(bundle) ? bundle[0] : bundle;
  if (!("output" in result)) throw new Error("Missing mapControls fixture.");
  await page.setContent(
    '<canvas style="position:absolute;left:20px;top:30px;width:300px;height:200px"></canvas>',
  );
  for (const chunk of result.output)
    if (chunk.type === "chunk")
      await page.addScriptTag({ content: chunk.code });
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setTouchEmulationEnabled", {
    enabled: true,
    maxTouchPoints: 2,
  });
  const compare = async (orthographic?: boolean) => {
    const [native, reference] = await page.evaluate(
      (o) => [window.mapFrame(o), window.mapReference()],
      orthographic,
    );
    native.forEach((v, i) => expect(v).toBeCloseTo(reference[i], 5));
    return native;
  };
  for (const orthographic of [false, true]) {
    await compare(orthographic);
    await page.mouse.move(140, 130);
    await page.mouse.down();
    await page.mouse.move(165, 150);
    const pan = await compare();
    expect(pan[1]).toBeCloseTo(0);
    expect(Math.abs(pan[0]) + Math.abs(pan[2])).toBeGreaterThan(0.1);
    await page.mouse.move(175, 145);
    await compare();
    await page.mouse.up();
    await page.mouse.down({ button: "right" });
    await page.mouse.move(190, 141);
    await compare();
    await page.mouse.up({ button: "right" });
    const beforeWheel = await compare();
    await page.mouse.wheel(0, -100);
    await page.waitForFunction(([z, zoom]) => {
      const p = window.mapFrame();
      return p[5] !== z || p[6] !== zoom;
    }, beforeWheel.slice(5));
    await compare();
    const touch = async (
      type: "touchStart" | "touchMove" | "touchEnd",
      coords: number[][],
    ) => {
      await session.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: coords.map(([x, y], id) => ({ x, y, id })),
      });
      await compare();
    };
    await touch("touchStart", [[132, 125]]);
    await touch("touchMove", [[145, 132]]);
    await touch("touchStart", [
      [145, 132],
      [185, 142],
    ]);
    await touch("touchMove", [
      [145, 132],
      [200, 152],
    ]);
    await touch("touchEnd", []);
  }
});
