import { expect, test } from "@playwright/test";
import { registerGpuReadbackTest } from "../fixtures/gpu-readback-check.js";
registerGpuReadbackTest();

test("GPU-written indirect commands select, hide and restore indexed and non-indexed mesh draws", async ({
  page,
}) => {
  const results = await page.evaluate(() => window.fourIndirectProbe!());
  const red = [255, 0, 0],
    blue = [0, 0, 255];
  for (const [i, r] of results.entries()) {
    expect(r.visible).toEqual([blue, red]);
    expect(r.picks).toEqual([false, true]);
    expect(r.empty).toEqual([blue, blue]);
    expect(r.shadow[0][0]).toBeGreaterThan(r.shadow[1][0] + 50);
    expect(r.reset).toEqual([red, i === 0 ? red : blue]);
  }
});

test("WebGPU cluster visibility and LOD commands produce CPU-equivalent pixels", async ({
  page,
}) => {
  const rows = await page.evaluate(() => window.fourMeshletProbe!());
  expect(rows.map((r) => r.equal)).toEqual([true, true, true, true, true]);
  expect(rows.map((r) => r.counts)).toEqual([
    [3, 3, 0, 0],
    [0, 0, 0, 3],
    [0, 0, 3, 0],
    [0, 0, 0, 0],
    [3, 3, 0, 0],
  ]);
  expect(rows.map((r) => r.red)).toEqual([
    [255, 0, 255],
    [0, 0, 255],
    [0, 255, 0],
    [0, 0, 0],
    [255, 0, 255],
  ]);
});

test("hierarchical depth occludes covered meshlets and keeps disoccluded, foreground and stale-view candidates", async ({
  page,
}) => {
  expect(await page.evaluate(() => window.fourMeshletDepthProbe!())).toEqual([
    [255, 255],
    [0, 255],
    [255, 0],
    [255, 255],
    [255, 255],
  ]);
});

test("visibility material resolve agrees with native perspective interpolation, texture, IDs and depth", async ({
  page,
}) => {
  const r = await page.evaluate(() => window.fourVisibilityProbe!());
  expect(r.max).toBeLessThanOrEqual(1);
  expect(r.nonblack).toBeGreaterThan(1000);
  expect(r.litMax).toBeLessThanOrEqual(1);
  expect(r.litEnergy).toBeGreaterThan(20000);
  expect(r.clipMax).toBeLessThanOrEqual(2);
  expect(r.clipEnergy).toBeGreaterThan(10000);
  expect(r.front).toEqual([0, 0, 255]);
  expect(r.corners).toEqual([
    [0, 0, 0],
    [0, 0, 0],
  ]);
  expect(r.winners).toEqual(
    ["0,0,0", "0,0,255", "0,255,255", "255,0,255", "255,255,255"].sort(),
  );
});

test("visibility resolves metallic-roughness, layered direct lights and alpha-tested front surfaces", async ({
  page,
}) => {
  const frames = await page.evaluate(() =>
    window.fourVisibilityStandardProbe!(),
  );
  expect(frames.map((f) => f.max)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0]);
  expect(frames[0].pixels).not.toEqual(frames[1].pixels);
  expect(frames[2].pixels[0]).toEqual([0, 0, 255]);
  expect(frames[3].pixels[1]).toEqual([0, 0, 255]);
  expect(frames[3].pixels[0]).not.toEqual(frames[4].pixels[0]);
  expect(frames[5].pixels[0]).not.toEqual(frames[3].pixels[0]);
});

test("GPU sorting networks and histogram permutations match r187", async ({
  page,
}) => {
  expect(await page.evaluate(() => window.fourGpuSortProbe!())).toEqual(
    Array(10).fill(true),
  );
});
