import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { createTiffTextureLoader } from "../src/tiff.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

const file = (name) =>
  Uint8Array.from(
    readFileSync(new URL("./fixtures/tiff/" + name + ".tif", import.meta.url)),
  );
const load = (bytes, options = {}) =>
  createTiffTextureLoader({ flipY: false, ...options }).load(
    new Response(bytes),
    "float.tif",
  );

it("converts linear grayscale and color float samples against Three.js r187", async () => {
  const r187 = recording.inOrder("converts linear grayscale and color float");

  for (const name of ["float-gray", "float-rgb"]) {
    const bytes = file(name);
    const ref = r187("ref");
    const native = await load(bytes, { colorSpace: "srgb" });
    expect(
      (
        await createTiffTextureLoader({
          flipY: false,
          colorSpace: "srgb",
        }).parse(bytes.buffer)
      ).data,
    ).toEqual(ref.data);
    expect(native.width).toBe(ref.width);
    expect(native.height).toBe(ref.height);
    expect(native.data).toEqual(ref.data);
  }
  const linear = await load(file("float-rgb"));
  expect([...linear.data.slice(0, 8)]).toEqual([
    0, 32, 64, 255, 64, 128, 255, 255,
  ]);
});

it("restores libtiff floating-point prediction and unpremultiplies separate alpha planes in source precision", async () => {
  const r187 = recording.inOrder("restores libtiff floating-point prediction");

  const rgb = r187("rgb");
  expect(
    (await load(file("float-rgb-predicted"), { colorSpace: "srgb" })).data,
  ).toEqual(rgb);
  const planar = await load(file("float-rgba-planar"), { colorSpace: "srgb" });
  const alphas = [0, 128, 255, 64, 191, 255];
  for (let i = 0; i < 6; i++) {
    expect([...planar.data.slice(i * 4, i * 4 + 3)]).toEqual(
      i ? [...rgb.slice(i * 4, i * 4 + 3)] : [0, 0, 0],
    );
    expect(planar.data[4 * i + 3]).toBe(alphas[i]);
  }
  const white = await load(file("float-gray-white"));
  const levels = [0, 191, 64, 223, 128, 0];
  expect([...white.data]).toEqual(
    levels.flatMap((v, i) => [v, v, v, alphas[i]]),
  );
});

it("rejects mixed floating-point representations, integer predictors and invalid float palette layouts", async () => {
  // Update classic little-endian IFD entries in the independent libtiff fixtures.
  function altered(name, tag, change) {
    const bytes = file(name),
      v = new DataView(bytes.buffer),
      dir = v.getUint32(4, true);
    for (let i = 0; i < v.getUint16(dir, true); i++) {
      const entry = dir + 2 + i * 12;
      if (v.getUint16(entry, true) === tag) {
        change(v, entry);
        return bytes;
      }
    }
    throw Error("Missing TIFF test tag");
  }
  await expect(
    load(
      altered("float-rgb", 339, (v, e) =>
        v.setUint16(v.getUint32(e + 8, true) + 2, 1, true),
      ),
    ),
  ).rejects.toThrow(/sample formats/);
  await expect(
    load(
      altered("float-rgb-predicted", 317, (v, e) =>
        v.setUint16(e + 8, 2, true),
      ),
    ),
  ).rejects.toThrow(/pixel layout/);
  await expect(
    load(altered("float-rgb", 262, (v, e) => v.setUint16(e + 8, 3, true))),
  ).rejects.toThrow(/pixel layout/);
});

it("takes a snapshot of float color conversion settings and applies the same resource limits to in-memory input", async () => {
  const bytes = file("float-rgb").buffer;
  const options = { flipY: false, colorSpace: "srgb" };
  const loader = createTiffTextureLoader(options);
  options.colorSpace = "linear";
  expect((await loader.parse(bytes, "colors.tif")).data[1]).toBe(99);
  await expect(
    createTiffTextureLoader({ maximumDecodedBytes: 8 }).parse(
      bytes,
      "bounded.tif",
    ),
  ).rejects.toThrow(/bounded.tif/);
});

it("decodes every ThunderScan code family against r187 and honors odd-width scanline padding", async () => {
  const r187 = recording.inOrder("decodes every ThunderScan code family");

  const bytes = file("thunder-even");
  expect((await load(bytes)).data).toEqual(r187("data"));
  const odd = await load(file("thunder-odd"));
  // libtiff returns packed rows ff ff f0 and 22 22 20, both white-is-zero.
  expect([...odd.data.filter((_, i) => i % 4 === 0)]).toEqual([
    0, 0, 0, 0, 0, 221, 221, 221, 221, 221,
  ]);
  // The first byte of the compressed block follows the classic IFD.
  const view = new DataView(bytes.buffer),
    dir = view.getUint32(4, true);
  const base = dir + 2 + view.getUint16(dir, true) * 12 + 4;
  const badRun = bytes.slice();
  badRun[base] = 63;
  await expect(load(badRun)).rejects.toThrow(/overflows/);
  const skipped = bytes.slice();
  skipped.fill(0x6a, base);
  await expect(load(skipped)).rejects.toThrow(/Incomplete/);
  const invalidBits = bytes.slice();
  new DataView(invalidBits.buffer).setUint16(dir + 2 + 2 * 12 + 8, 8, true);
  await expect(load(invalidBits)).rejects.toThrow(/four-bit/);
});
