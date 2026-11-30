import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { build } from "vite";

test("free flight matches r187 camera transforms after keyboard, mouse steering and drag sequences", async ({
  page,
}) => {
  const bundle = await build({
    logLevel: "error",
    build: {
      write: false,
      minify: false,
      lib: {
        entry: fileURLToPath(
          new URL("./fixtures/fly-controls-page.ts", import.meta.url),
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
  const frame = async (dt: number, drag?: boolean, auto?: boolean) => {
    const [native, reference] = await page.evaluate(
      ([t, d, a]) => window.flightFrame(t, d, a),
      [dt, drag, auto] as const,
    );
    native.forEach((v, i) => expect(v).toBeCloseTo(reference[i], 10));
    return native;
  };
  await page.mouse.move(120, 80);
  for (const k of ["w", "d", "r", "q", "ArrowUp", "ArrowLeft"])
    await page.keyboard.down(k);
  for (const t of [0.125, 0.25, 0.03125]) await frame(t);
  for (const k of ["w", "d", "r", "q", "ArrowUp", "ArrowLeft"])
    await page.keyboard.up(k);
  await page.mouse.move(160, 55);
  await page.mouse.down();
  await frame(0.5);
  await page.mouse.up();
  await page.mouse.down({ button: "right" });
  await frame(0.25);
  await page.mouse.up({ button: "right" });
  await page.mouse.move(120, 80);
  const idle = await frame(0, true);
  await page.mouse.move(180, 120);
  expect(await frame(0.2)).toEqual(idle);
  await page.mouse.down();
  await page.mouse.move(60, 40);
  await frame(0.2);
  await page.mouse.up();
  const stopped = await frame(0.2);
  expect(await frame(0.2)).toEqual(stopped);
  await frame(0, false, true);
  await page.keyboard.down("s");
  await frame(0.2);
  await page.keyboard.up("s");
  await frame(0.2);
});
