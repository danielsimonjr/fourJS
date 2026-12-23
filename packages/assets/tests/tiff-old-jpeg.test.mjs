import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { createTiffTextureLoader } from "../src/tiff.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

const file = (name) =>
  Uint8Array.from(
    readFileSync(
      new URL("./fixtures/tiff/old-jpeg-" + name + ".tif", import.meta.url),
    ),
  );
// The JPEG images were decoded by UTIF, which ships with three r187. The name
// covers every byte of the stream the TIFF loader assembles.
function decodeJpeg(encoded) {
  const stream = new Uint8Array(encoded),
    digest = createHash("sha256").update(stream).digest("hex").slice(0, 16);
  const { width, height, rgb } = recording(`JPEG ${digest}`);
  const data = new Uint8Array(width * height * 4).fill(255);
  for (let p = 0; p < width * height; p++)
    data.set(rgb.subarray(p * 3, p * 3 + 3), p * 4);
  return { width, height, data };
}
const parse = (bytes) =>
  createTiffTextureLoader({ flipY: false, decodeJpeg }).parse(bytes.buffer);
function entry(bytes, tag) {
  const view = new DataView(bytes.buffer),
    offset = view.getUint32(4, true);
  for (let i = 0; i < view.getUint16(offset, true); i++) {
    const at = offset + 2 + i * 12;
    if (view.getUint16(at, true) === tag)
      return { view, at, value: view.getUint32(at + 8, true) };
  }
  throw Error("Missing test tag " + tag);
}
it("decodes complete, table-offset and shared-header TIFF 6.0 JPEG scans to the same pixels as r187", async () => {
  const full = file("full");
  const ref = recording("TIFFLoader image");
  for (const name of ["full", "tables", "header"]) {
    const asset = await parse(file(name));
    expect(asset.width).toBe(ref.width);
    expect(asset.height).toBe(name === "header" ? 2 * ref.height : ref.height);
    expect(asset.data.slice(0, ref.data.length)).toEqual(ref.data);
    expect(asset.data.slice(-ref.data.length)).toEqual(ref.data);
  }
  // A complete interchange stream can stand in for the strip directory.
  for (const [oldTag, newTag] of [
    [273, 513],
    [279, 514],
  ]) {
    const { view, at } = entry(full, oldTag);
    view.setUint16(at, newTag, true);
  }
  expect((await parse(full)).data).toEqual(ref.data);
});
it("validates old JPEG directory tables and segment boundaries before invoking the decoder", async () => {
  function change(name, tag, edit) {
    const bytes = file(name),
      { view, at, value } = entry(bytes, tag);
    edit(bytes, view, at, value);
    return bytes;
  }
  for (const [tag, edit] of [
    [512, (_, v, i) => v.setUint16(i + 8, 14, true)],
    [519, (_, v, i) => v.setUint16(i, 1500, true)],
    [519, (_, v, i, p) => v.setUint32(p, 999999, true)],
    [
      520,
      (b, v, i, p) =>
        b.fill(255, v.getUint32(p, true), v.getUint32(p, true) + 16),
    ],
    [530, (_, v, i) => v.setUint16(i + 8, 7, true)],
  ])
    await expect(parse(change("tables", tag, edit))).rejects.toThrow();
  for (const edit of [
    (b, p) => (b[p] = 1),
    (b, p) => (b[p + 2] = 1),
    (b, p) => (b[p + 4] = 255),
    (b, p) => {
      const i = b.indexOf(192, p);
      b[i + 8] = 1;
    },
  ])
    await expect(
      parse(change("header", 513, (b, _v, _i, p) => edit(b, p))),
    ).rejects.toThrow();
  await expect(
    parse(
      change("header", 273, (b, v, _i, p) => {
        const i = v.getUint32(p, true);
        b[i + 2] = 255;
      }),
    ),
  ).rejects.toThrow(/scan header/);
  await expect(
    parse(
      change("header", 273, (b, v, _i, p) => {
        b[v.getUint32(p, true)] = 1;
      }),
    ),
  ).rejects.toThrow(/scan header/);
});

it("applies TIFF RGB weights and black and white references to decoded full-range JPEG pixels", async () => {
  function calibrated(weights, levels) {
    const original = file("full"),
      first = new DataView(original.buffer);
    const oldOffset = first.getUint32(4, true),
      count = first.getUint16(oldOffset, true);
    const newIfd = original.length,
      valuesAt = newIfd + 2 + (count + 2) * 12 + 4;
    const bytes = new Uint8Array(
        valuesAt + (weights.length + levels.length) * 8,
      ),
      v = new DataView(bytes.buffer);
    bytes.set(original);
    v.setUint32(4, newIfd, true);
    v.setUint16(newIfd, count + 2, true);
    bytes.set(
      original.subarray(oldOffset + 2, oldOffset + 2 + count * 12),
      newIfd + 2,
    );
    let entry = newIfd + 2 + count * 12,
      ptr = valuesAt;
    for (const [tag, values] of [
      [529, weights],
      [532, levels],
    ]) {
      v.setUint16(entry, tag, true);
      v.setUint16(entry + 2, 5, true);
      v.setUint32(entry + 4, values.length, true);
      v.setUint32(entry + 8, ptr, true);
      for (const number of values) {
        v.setUint32(ptr, Math.round(number * 1000), true);
        v.setUint32(ptr + 4, 1000, true);
        ptr += 8;
      }
      entry += 12;
    }
    return bytes;
  }
  const weights = [0.299, 0.587, 0.114],
    limited = [16, 235, 128, 240, 128, 240];
  const loader = createTiffTextureLoader({
    flipY: false,
    decodeJpeg: () => {
      const data = new Uint8Array(16 * 8 * 4);
      data.set([
        16, 16, 16, 255, 235, 235, 235, 255, 126, 126, 126, 255, 150, 90, 60,
        255,
      ]);
      return { width: 16, height: 8, data };
    },
  });
  const low = await loader.parse(calibrated(weights, limited).buffer);
  expect([...low.data.slice(0, 12)]).toEqual([
    0, 0, 0, 255, 255, 255, 255, 255, 128, 128, 128, 255,
  ]);
  const full = await loader.parse(
    calibrated(weights, [0, 255, 128, 255, 128, 255]).buffer,
  );
  expect([...full.data.slice(12, 16)]).toEqual([150, 90, 60, 255]);
  const rec709 = await loader.parse(
    calibrated([0.2126, 0.7152, 0.0722], [0, 255, 128, 255, 128, 255]).buffer,
  );
  expect([...rec709.data.slice(12, 16)]).toEqual([156, 94, 58, 255]);
  await expect(
    loader.parse(calibrated([0.2, 0.3], limited).buffer),
  ).rejects.toThrow(/count/);
  await expect(
    loader.parse(calibrated([0.2, 0.3, 0.6], limited).buffer),
  ).rejects.toThrow(/calibration/);
  await expect(
    loader.parse(calibrated(weights, [12, 12, 128, 255, 128, 255]).buffer),
  ).rejects.toThrow(/calibration/);
});
