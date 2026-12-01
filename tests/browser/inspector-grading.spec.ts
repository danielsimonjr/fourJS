import { registerGradingInspectorTest } from "./fixtures/inspector-grading-check.js";
registerGradingInspectorTest();

import { expect, test } from "@playwright/test";
import { loadProbe } from "./fixtures/cube-background-check.js";

declare global {
  interface Window {
    mountCurveEditors(): void;
    curveEditorState(): { x: number; y: number }[][];
    resizeCurveEditors(width: number): void;
  }
}

test("curve canvas pointer and keyboard edits match r187 before and after resizing", async ({
  page,
}) => {
  await loadProbe(
    page,
    "inspector-grading-page.mjs",
    "[data-grade-inspector='ready']",
  );
  await page.evaluate(() => window.mountCurveEditors());
  const canvases = ["#native-curve canvas", "#r187-curve canvas"];
  async function position(selector: string, x: number, y: number) {
    const el = page.locator(selector);
    await el.scrollIntoViewIfNeeded();
    return el.evaluate(
      (canvas, [x, y]) => {
        const c = canvas as HTMLCanvasElement,
          r = c.getBoundingClientRect();
        return {
          x: r.left + ((28 + x * (c.width - 38)) * r.width) / c.width,
          y: r.top + ((10 + (1 - y) * (c.height - 26)) * r.height) / c.height,
        };
      },
      [x, y],
    );
  }
  async function compare(count: number) {
    const [native, ref] = await page.evaluate(() => window.curveEditorState());
    expect(native).toHaveLength(count);
    expect(ref).toHaveLength(count);
    native.forEach((point, i) => {
      expect(point.x).toBeCloseTo(ref[i].x, 5);
      expect(point.y).toBeCloseTo(ref[i].y, 5);
    });
    return native;
  }
  async function click(x: number, y: number, double = false) {
    for (const selector of canvases) {
      const p = await position(selector, x, y);
      if (double) await page.mouse.dblclick(p.x, p.y);
      else await page.mouse.click(p.x, p.y);
    }
  }
  async function drag(
    x: number,
    y: number,
    tx: number,
    ty: number,
    key?: string,
  ) {
    for (const selector of canvases) {
      const from = await position(selector, x, y),
        to = await position(selector, tx, ty);
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(to.x, to.y, { steps: 4 });
      await page.mouse.up();
      if (key) await page.keyboard.press(key);
    }
  }
  await expect
    .poll(() =>
      page
        .locator(canvases[1])
        .evaluate((el) => (el as HTMLCanvasElement).width),
    )
    .toBe(256);
  await click(0.28, 0.7);
  await compare(3);
  await click(0.65, 0.25);
  await compare(4);
  await drag(0.28, 0.7, 0.82, 0.6);
  const crossed = await compare(4);
  expect(crossed[2].x).toBeCloseTo(0.82, 2);
  await drag(0, 0, 0.15, 0.35);
  await drag(1, 1, 0.9, 0.8);
  const bound = await compare(4);
  expect(bound[0].x).toBe(0);
  expect(bound[3].x).toBe(1);
  await click(0, 0.35, true);
  await compare(4);
  await drag(0.82, 0.6, 0.45, 0.9, "Escape");
  const canceled = await compare(4);
  expect(canceled[2].x).toBe(crossed[2].x);
  await click(0.65, 0.25, true);
  await compare(3);
  await drag(0.82, 0.6, 0.74, 0.55, "Backspace");
  await compare(2);
  await page.evaluate(() => window.resizeCurveEditors(190));
  for (const selector of canvases)
    await expect
      .poll(() =>
        page
          .locator(selector)
          .evaluate((el) => (el as HTMLCanvasElement).width),
      )
      .toBe(190);
  await click(0.45, 0.65);
  const resized = await compare(3);
  expect(resized[1].x).toBeCloseTo(0.45, 2);
});
