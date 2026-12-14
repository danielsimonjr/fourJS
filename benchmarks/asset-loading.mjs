// §92. Fixtures and assertions stay outside timed regions.
import assert from "node:assert/strict";
import { PerformanceObserver } from "node:perf_hooks";
import {
  AssetManager,
  createStlLoader,
  createTgaTextureLoader,
  jsonLoader,
} from "@fourjs/assets";
import { Texture } from "@fourjs/render";
import { TextureCache } from "../packages/render-webgl/dist/gl-texture.js";
import { hostRecord, printReport, summarize, writeResult } from "./harness.mjs";

const count = 4096;
const json = new TextEncoder().encode(
  JSON.stringify(
    Array.from({ length: count }, (_, id) => ({ id, name: "mesh-" + id })),
  ),
);
// Binary STL, 4096 triangles on a grid with +Z normals.
const model = new Uint8Array(84 + count * 50);
const view = new DataView(model.buffer);
view.setUint32(80, count, true);
for (let i = 0; i < count; i++) {
  const x = i % 64,
    y = Math.floor(i / 64);
  [0, 0, 1, x, y, 0, x + 1, y, 0, x, y + 1, 0].forEach((v, j) =>
    view.setFloat32(84 + i * 50 + j * 4, v, true),
  );
}
// 24-bit uncompressed TGA with a horizontal red ramp.
const side = 256;
const image = new Uint8Array(18 + side * side * 3);
image[2] = 2;
image[13] = image[15] = 1;
image[16] = 24;
for (let i = 0; i < side * side; i++) image[20 + 3 * i] = i % side;
const stl = createStlLoader(),
  tga = createTgaTextureLoader();
const warmup = 5,
  samples = 30;
const scenarios = [];
function report(scenario, elapsed, payloadBytes) {
  const timing = summarize(elapsed);
  scenarios.push({
    scenario,
    timing,
    payloadBytes,
    ...(payloadBytes
      ? { bytesPerSecond: (payloadBytes * 1000) / timing.meanMs }
      : {}),
  });
}

async function loadJson(scenario) {
  let requests = 0;
  const url = "/fixtures/meshes.json";
  const assets = new AssetManager({
    fetch: () => {
      requests++;
      return Promise.resolve(new Response(json));
    },
  });
  const cached = scenario === "cached",
    shared = scenario === "shared";
  const elapsed = [];
  try {
    const pinned = cached ? await assets.load(url, jsonLoader) : null;
    for (let i = 0; i < warmup + samples; i++) {
      const start = performance.now();
      const request = assets.load(url, jsonLoader);
      const result = shared
        ? await Promise.all([request, assets.load(url, jsonLoader)])
        : await request;
      const duration = performance.now() - start;
      const rows = shared ? result[0] : result;
      assert.ok(Array.isArray(rows));
      assert.equal(rows.length, count);
      assert.equal(rows[count - 1].name, "mesh-" + (count - 1));
      if (cached) assert.equal(rows, pinned);
      if (shared) {
        assert.equal(rows, result[1]);
        assert.equal(assets.release(url, jsonLoader), false);
      }
      assert.equal(assets.release(url, jsonLoader), !cached);
      if (i >= warmup) elapsed.push(duration);
    }
    if (cached) assert.ok(assets.release(url, jsonLoader));
    assert.equal(requests, cached ? 1 : warmup + samples);
  } finally {
    assets.dispose();
  }
  report(scenario, elapsed, cached ? 0 : json.byteLength);
}
for (const mode of ["uncached", "cached", "shared"]) await loadJson(mode);

// Count CPU staging into a fixed destination instead of simulating GPU time.
const staging = new Uint8Array(side * side * 4);
let uploads = 0;
/** @typedef {import("@fourjs/render-webgl").WebglContext} Context */
/** @type {Pick<Context,"createTexture"|"bindTexture"|"texParameteri"|"pixelStorei"|"deleteTexture"|"texImage2D">} */
const gl = {
  createTexture: () => ({}),
  bindTexture() {},
  texParameteri() {},
  pixelStorei() {},
  deleteTexture() {},
  texImage2D(
    _target,
    _level,
    _internal,
    _w,
    _h,
    _border,
    _format,
    _type,
    data,
  ) {
    staging.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    uploads++;
  },
};
const modelTimes = [],
  imageTimes = [],
  uploadTimes = [];
for (let i = 0; i < warmup + samples; i++) {
  let start = performance.now();
  const mesh = stl.parse(model.buffer);
  const modelMs = performance.now() - start;
  assert.equal(mesh.positions.length, count * 9);
  assert.equal(mesh.positions.at(-2), 64);
  assert.equal(mesh.normals.at(-1), 1);
  start = performance.now();
  const decoded = await tga.parse(image.buffer);
  const imageMs = performance.now() - start;
  const texture = new Texture(decoded);
  const cache = new TextureCache(/** @type {Context} */ (gl));
  try {
    uploads = 0;
    staging.fill(0);
    start = performance.now();
    const handle = cache.acquire(texture);
    const uploadMs = performance.now() - start;
    assert.ok(handle);
    assert.equal(uploads, 1);
    assert.equal(decoded.data.at(-4), 255);
    assert.deepEqual(staging, decoded.data);
    if (i >= warmup) {
      modelTimes.push(modelMs);
      imageTimes.push(imageMs);
      uploadTimes.push(uploadMs);
    }
  } finally {
    cache.dispose();
    texture.dispose();
    decoded.dispose();
  }
}
report("binary-stl-parse", modelTimes, model.byteLength);
report("tga-decode", imageTimes, image.byteLength);
report("webgl-cpu-staging", uploadTimes, staging.byteLength);

// Separate lifecycle experiment. Sample resident memory after loading and
// after disposal. Retained deltas are process-level observations, not leaks.
async function lifecycle() {
  const cycles = 30;
  const collect =
    globalThis.gc ?? (globalThis.Bun ? () => globalThis.Bun.gc(true) : null);
  const supported = PerformanceObserver.supportedEntryTypes?.includes("gc");
  let gcCount = 0,
    gcDurationMs = 0;
  const observer = supported
    ? new PerformanceObserver((list) => {
        for (const event of list.getEntries()) {
          gcCount++;
          gcDurationMs += event.duration;
        }
      })
    : null;
  let fetches = 0;
  const manager = new AssetManager({
    fetch: (path) => {
      fetches++;
      return Promise.resolve(
        new Response(path.endsWith(".stl") ? model : image),
      );
    },
  });
  async function cycle() {
    const mesh = await manager.load("model.stl", stl);
    const pixels = await manager.load("image.tga", tga);
    assert.equal(mesh.positions.length, count * 9);
    assert.equal(pixels.data.length, staging.length);
    const usage = process.memoryUsage();
    assert.ok(manager.release("image.tga", tga));
    assert.ok(pixels.isDisposed);
    assert.ok(manager.release("model.stl", stl));
    return usage;
  }
  await cycle();
  fetches = 0;
  collect?.();
  const before = process.memoryUsage();
  let peakHeapBytes = before.heapUsed,
    peakResidentBytes = before.rss,
    peakExternalBytes = before.external;
  observer?.observe({ entryTypes: ["gc"] });
  try {
    for (let i = 0; i < cycles; i++) {
      const usage = await cycle();
      peakHeapBytes = Math.max(peakHeapBytes, usage.heapUsed);
      peakResidentBytes = Math.max(peakResidentBytes, usage.rss);
      peakExternalBytes = Math.max(peakExternalBytes, usage.external);
    }
  } finally {
    manager.dispose();
  }
  collect?.();
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  observer?.disconnect();
  assert.equal(fetches, cycles * 2);
  const after = process.memoryUsage();
  return {
    cycles,
    fetches,
    forcedCollection: !!collect,
    baselineHeapBytes: before.heapUsed,
    baselineExternalBytes: before.external,
    baselineResidentBytes: before.rss,
    peakHeapBytes,
    peakExternalBytes,
    peakResidentBytes,
    retainedHeapDeltaBytes: after.heapUsed - before.heapUsed,
    retainedExternalDeltaBytes: after.external - before.external,
    retainedResidentDeltaBytes: after.rss - before.rss,
    gc: supported
      ? { gcCount, gcDurationMs }
      : { skipped: "Runtime does not provide GC performance entries" },
    note: "Sampled peaks after paired loads. Deltas include runtime overhead and allocator reuse. GC observations include requested final collection when available.",
  };
}
const record = {
  benchmark: "asset-loading",
  ...hostRecord(),
  recordedAt: new Date().toISOString(),
  _note:
    "In-memory JSON includes Response and manager. Shared is a pair of concurrent requests with one payload. STL and TGA parse preloaded bytes. Staging measures TextureCache acquisition plus one RGBA copy on a counting WebGL context. No network or driver time.",
  gpuUpload: { skipped: "No GPU context in CPU benchmark. See #1414." },
  meshes: count,
  triangles: count,
  textureSide: side,
  warmup,
  samples,
  scenarios,
  memory: await lifecycle(),
};
printReport([JSON.stringify(record), writeResult(record.benchmark, record)]);
