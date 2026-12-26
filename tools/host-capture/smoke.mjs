import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const html = await readFile("dist/host-capture/index.html", "utf8");
const browser = await chromium.launch({ args: ["--mute-audio"] });
try {
  const page = await browser.newPage();
  await page.route("https://capture.invalid/", (route) =>
    route.fulfill({ contentType: "text/html", body: html }),
  );
  await page.goto("https://capture.invalid/");
  await page.click("#start");
  await page.locator("pre").filter({ hasText: "requestSession" }).waitFor();
  // Rotate after startup so stale or rounded canvas dimensions skew the scale.
  await page.setViewportSize({ width: 560, height: 821 });
  await page.evaluate(() => {
    const canvas = document.querySelector("canvas");
    const { left, top } = canvas.getBoundingClientRect();
    for (const [type, pointerId, x, y] of [
      ["pointerdown", 1, 20, 150],
      ["pointerdown", 2, 70, 150],
      ["pointermove", 2, 20, 50],
      ["pointercancel", 2, 20, 50],
      ["pointermove", 1, 40, 130],
    ]) {
      canvas.dispatchEvent(
        new PointerEvent(type, {
          pointerId,
          pointerType: "touch",
          clientX: left + x,
          clientY: top + y,
        }),
      );
    }
  });
  await page.click("#audio");
  await page.waitForFunction(() =>
    document.querySelector("pre").textContent.includes('"closed"'),
  );
  const download = page.waitForEvent("download");
  await page.click("#save");
  const trace = JSON.parse(
    await readFile(await (await download).path(), "utf8"),
  );
  assert.match(trace.commit, /^[a-f0-9]{40}$/);
  const touch = trace.events.filter((e) => e.type === "pointermove");
  assert.equal(touch.length, 2);
  assert.equal(touch[0].updates, touch[1].updates);
  assert.equal(trace.events.find((e) => e.type === "disposed").positionX, -1);
  for (const e of touch) {
    assert.equal(e.trusted, false);
    assert.ok(
      Math.abs(e.scale - 2) < 1e-5 && Math.abs(e.rotation - Math.PI / 2) < 1e-5,
    );
  }
  const [left, right, near, far, resumed, silent] = trace.events
    .filter((e) => e.rms)
    .map((e) => e.rms);
  assert.ok(
    left[0] > left[1] && right[1] > right[0] && resumed[0] > resumed[1],
  );
  assert.ok(Math.abs(far[0] / near[0] - 0.25) < 0.02);
  assert.deepEqual(silent, [0, 0]);
  console.log("Capture smoke passed", trace.commit);
} finally {
  await browser.close();
}
