import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import UTIF from "three/addons/libs/utif.module.js";
import { TIFFLoader } from "three/addons/loaders/TIFFLoader.js";
import { createTiffTextureLoader } from "../src/tiff.js";

const file = (name) =>
  Uint8Array.from(
    readFileSync(
      new URL("./fixtures/tiff/old-jpeg-" + name + ".tif", import.meta.url),
    ),
  );
function decodeJpeg(encoded) {
  const decoder = new UTIF.JpegDecoder();
  decoder.parse(new Uint8Array(encoded));
  const { width, height } = decoder;
  const rgb = decoder.getData({
    width,
    height,
    forceRGB: true,
    isSourcePDF: false,
  });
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
  const ref = new TIFFLoader().parse(full.buffer);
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
