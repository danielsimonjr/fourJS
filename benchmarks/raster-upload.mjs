// RFC 0004 WP-RS.4. Run node benchmarks/raster-upload.mjs after bun run build.
import assert from "node:assert/strict";
import { Rectangle2 } from "@fourjs/math";
import { CanvasTexture, DecodedImageSource } from "@fourjs/render";
import { TextureCache } from "../packages/render-webgl/dist/gl-texture.js";
import { hostRecord, printReport, writeResult } from "./harness.mjs";

const width = 1024,
  height = 1024;
const uploads = [];
const gl = {
  createTexture: () => ({}),
  bindTexture() {},
  texParameteri() {},
  deleteTexture() {},
  pixelStorei() {},
  texImage2D(_target, _level, _internal, w, h, _border, _format, _type, data) {
    uploads.push({ method: "texImage2D", w, h, bytes: data.byteLength });
  },
  texSubImage2D(_target, _level, _x, _y, w, h, _format, _type, data) {
    uploads.push({ method: "texSubImage2D", w, h, bytes: data.byteLength });
  },
};
/** @type {Partial<import("@fourjs/render-webgl").WebglContext>} */
const context = gl;
const cache = new TextureCache(
  /** @type {import("@fourjs/render-webgl").WebglContext} */ (context),
);
const source = new DecodedImageSource(
  { width, height, data: new Uint8Array(width * height * 4) },
  { copy: false },
);
const texture = new CanvasTexture(source);
function upload(region) {
  uploads.length = 0;
  texture.invalidate(region);
  texture.update();
  cache.acquire(texture);
  assert.equal(uploads.length, 1);
  return uploads[0];
}
const full = upload();
assert.equal(full.bytes, width * height * 4);
const rows = [5, 50, 100].map((requestedPercent) => {
  const lines = Math.round((height * requestedPercent) / 100);
  const regional = upload(new Rectangle2(0, 0, width, lines));
  assert.equal(regional.bytes, width * lines * 4);
  if (lines < height) assert.equal(regional.method, "texSubImage2D");
  return {
    requestedPercent,
    regional,
    savedBytes: full.bytes - regional.bytes,
  };
});
cache.dispose();
texture.dispose();
const record = {
  benchmark: "raster-upload",
  recordedAt: new Date().toISOString(),
  ...hostRecord(),
  _note:
    "WebGL texture payload bytes on a counting context. Excludes CPU pixel reads and driver costs.",
  full,
  rows,
};
printReport([JSON.stringify(record), writeResult("raster-upload", record)]);
