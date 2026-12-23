import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { build } from "vite";

declare global {
  interface Window {
    touchHandled: Promise<void>;
  }
}

test("first-person unlocked navigation matches r187 during steering, keyboard movement and touch", async ({
  page,
}) => {
  const bundle = await build({
    logLevel: "error",
    build: {
      write: false,
      minify: false,
      lib: {
        entry: fileURLToPath(
          new URL("./fixtures/first-person-page.ts", import.meta.url),
        ),
        formats: ["iife"],
        name: "flight",
      },
    },
  });
  const result = Array.isArray(bundle) ? bundle[0] : bundle;
  if (!("output" in result)) throw new Error("Missing flight fixture.");
  await page.setContent(
    '<canvas style="position:absolute;left:20px;top:30px;width:200px;height:100px"></canvas>',
  );
  for (const chunk of result.output)
    if (chunk.type === "chunk")
      await page.addScriptTag({ content: chunk.code });
  const frame = async (dt: number, mode?: number) => {
    const [n, r] = await page.evaluate(([d, m]) => window.personFrame(d, m), [
      dt,
      mode,
    ] as const);
    n.forEach((v, i) => expect(v).toBeCloseTo(r[i], 9));
    return n;
  };
  const rest = await frame(0);
  await page.mouse.move(209, 70);
  expect(await frame(0.2)).toEqual(rest);
  await page.keyboard.down("w");
  await page.keyboard.down("d");
  await page.keyboard.down("r");
  await frame(0.2);
  await page.mouse.down();
  await page.mouse.move(153, 51);
  for (const dt of [0.13, 0.23, 0.7]) await frame(dt);
  await page.mouse.up();
  await page.keyboard.up("w");
  await page.keyboard.up("r");
  await page.keyboard.up("d");
  await frame(0.3);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(165, 120);
  await frame(0.1, 1);
  await frame(30);
  await page.mouse.up({ button: "right" });
  await frame(0.1);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setTouchEmulationEnabled", {
    enabled: true,
    maxTouchPoints: 2,
  });
  const touch = async (
    type: "touchStart" | "touchMove" | "touchEnd",
    positions: number[][],
  ) => {
    // Chromium can answer the command before the page has handled the event. The
    // r187 poses are recorded, so each frame must start from the same input.
    const [event, count] = {
      touchStart: ["pointerdown", 1] as const,
      touchMove: ["pointermove", 1] as const,
      touchEnd: ["pointerup", 2] as const,
    }[type];
    await page.evaluate(
      ([name, expected]) => {
        let seen = 0;
        window.touchHandled = new Promise((resolve) => {
          const listener = () => {
            if (++seen < expected) return;
            window.removeEventListener(name, listener);
            resolve();
          };
          window.addEventListener(name, listener);
        });
      },
      [event, count] as const,
    );
    await cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: positions.map(([x, y], id) => ({ x, y, id })),
    });
    await page.evaluate(() => window.touchHandled);
    await frame(0.16);
  };
  await touch("touchStart", [[90, 65]]);
  await touch("touchMove", [[103, 82]]);
  await touch("touchStart", [
    [103, 82],
    [155, 88],
  ]);
  await touch("touchMove", [
    [103, 82],
    [172, 91],
  ]);
  await touch("touchEnd", []);
  await frame(0.4, 2);
  await frame(0.2);
});
