// §92 in-memory loading, including the manager and UTF-8 JSON loader.
import assert from "node:assert/strict";
import { AssetManager, jsonLoader } from "@fourjs/assets";
import { hostRecord, printReport, summarize, writeResult } from "./harness.mjs";

const count = 4096;
const bytes = new TextEncoder().encode(
  JSON.stringify(
    Array.from({ length: count }, (_, id) => ({ id, name: "mesh-" + id })),
  ),
);
const url = "/fixtures/meshes.json";
let requests = 0;
const assets = new AssetManager({
  fetch: (path) => {
    assert.equal(path, url);
    requests++;
    return Promise.resolve(new Response(bytes));
  },
});
const warmup = 5;
const samples = 30;
const durations = [];
try {
  for (let i = 0; i < warmup + samples; i++) {
    const start = performance.now();
    const rows = await assets.load(url, jsonLoader);
    const duration = performance.now() - start;
    assert.ok(Array.isArray(rows));
    assert.equal(rows.length, count);
    assert.equal(rows[count - 1].name, "mesh-" + (count - 1));
    assert.ok(assets.release(url, jsonLoader));
    if (i >= warmup) durations.push(duration);
  }
  assert.equal(requests, warmup + samples);
} finally {
  assets.dispose();
}
const timing = summarize(durations);
const record = {
  benchmark: "asset-loading",
  host: hostRecord(),
  recordedAt: new Date().toISOString(),
  _note:
    "Uncached in-memory JSON loads. Includes Response construction and decoding, excludes network, file I/O, validation and release.",
  bytesPerLoad: bytes.byteLength,
  warmup,
  timing,
  bytesPerSecond: (bytes.byteLength * 1000) / timing.meanMs,
};
printReport([JSON.stringify(record), writeResult(record.benchmark, record)]);
