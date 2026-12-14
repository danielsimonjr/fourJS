import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { build } from "vite";

test("renders spatial panning, buffer transport and frequency analysis offline", async ({
  page,
}) => {
  const result = await build({
    logLevel: "error",
    build: {
      write: false,
      minify: false,
      target: "es2022",
      lib: {
        entry: fileURLToPath(
          new URL("fixtures/spatial-audio-page.ts", import.meta.url),
        ),
        formats: ["es"],
      },
    },
  });
  const output = Array.isArray(result) ? result[0] : result;
  if (!("output" in output)) throw new Error("Missing spatial audio fixture");
  await page.goto("http://localhost:4173/");
  await page.addScriptTag({
    type: "module",
    content: output.output
      .filter((chunk) => chunk.type === "chunk")
      .map((chunk) => chunk.code)
      .join("\n"),
  });
  await page.waitForFunction(
    () => typeof window.spatialAudioSides === "function",
  );
  const [left, right] = await page.evaluate(() => window.spatialAudioSides());
  expect(left[0]).toBeGreaterThan(1);
  expect(left[1]).toBeLessThan(left[0] * 0.001);
  expect(right[1]).toBeGreaterThan(1);
  expect(right[0]).toBeLessThan(right[1] * 0.001);
  const routed = await page.evaluate(() => window.routingReference(false));
  const upstream = await page.evaluate(() => window.routingReference(true));
  expect(routed.bins).toEqual(upstream.bins);
  expect(routed.average).toBeGreaterThan(0);
  expect(routed.average).toEqual(upstream.average);
  expect(routed.pose.slice(0, 3)).toEqual([2, 2, 3]);
  routed.pose.forEach((v, i) => expect(v).toBeCloseTo(upstream.pose[i], 6));
  const error = Math.max(
    ...routed.samples.map((v, i) => Math.abs(v - upstream.samples[i])),
  );
  expect(error).toBeLessThan(1e-6);
  expect(routed.samples[1023]).toBeCloseTo(0.09375, 5);
  expect(routed.samples[2047]).toBeCloseTo(0.046875, 5);
  expect(routed.samples[3071]).toBeCloseTo(0.1875, 5);
  const glide = await page.evaluate(() => window.rateGlideReference());
  expect(glide.error).toBeLessThan(1e-6);
  expect(Math.abs(glide.sample)).toBeGreaterThan(0.01);
  const bounded = await page.evaluate(() => window.boundedAudioReference());
  expect(bounded).toEqual([
    [0, 0, 193 / 1024, 576 / 1024, 0],
    [0, 0, 193 / 1024, 320 / 1024, 0],
  ]);
  const cloned = await page.evaluate(() => window.clonedAudioReference());
  expect(cloned.error).toBeLessThan(1e-6);
  expect(cloned.first).toBeGreaterThan(0);
  expect(cloned.copy).toBeGreaterThan(0);
  expect(cloned.last).toBeGreaterThan(0);
  expect(cloned.after).toBe(0);
  expect(await page.evaluate(() => window.replacedAudioReference())).toEqual([
    0, 0.25, 0, 0.75,
  ]);
  const playback = await page.evaluate(() => window.audioBufferProbe());
  const expected = [64, 0, 384, 832, 640, 512, 0];
  playback.samples.forEach((sample, i) =>
    expect(sample).toBeCloseTo(expected[i], 3),
  );
  expect(playback.peak).toBe(16);
  expect(playback.average).toBeGreaterThan(0);
  const cones = await page.evaluate(() => window.directionalConeReference());
  for (const [native, upstream] of cones)
    expect(native).toBeCloseTo(upstream, 6);
  expect(cones[0][0]).toBeGreaterThan(cones[1][0]);
  expect(cones[1][0]).toBeGreaterThan(0);
  expect(cones[2][0]).toBe(0);
  const [moving, reference] = await page.evaluate(() =>
    window.movingPoseReference(),
  );
  moving.forEach((sample, i) => expect(sample).toBeCloseTo(reference[i], 6));
  expect(moving[0]).toBeLessThan(moving[2]);
  expect(moving[2]).toBeLessThan(moving[4]);
  expect(moving[4]).toBeCloseTo(moving[5], 6);
  const front = await page.evaluate(() => window.renderAudioCone(1));
  const back = await page.evaluate(() => window.renderAudioCone(-1));
  expect(front[0]).toBe(0);
  expect(front[1]).toBeGreaterThan(0.005);
  expect(front[2] / front[1]).toBeCloseTo(16, 3);
  expect(back).toEqual([0, 0, 0]);
  const decoded = await page.evaluate(() => window.decodeAudioProbe());
  expect(decoded.cached).toBe(true);
  expect(decoded.channels).toBe(1);
  expect(decoded.frames).toBe(8);
  expect(decoded.samples[0]).toBe(0);
  expect(decoded.samples[1]).toBeCloseTo(0.25, 4);
  expect(decoded.samples[2]).toBeCloseTo(0.25, 4);
  expect(decoded.samples[3]).toBe(0);
});
