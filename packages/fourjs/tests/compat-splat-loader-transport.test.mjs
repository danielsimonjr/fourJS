import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { expect, it, vi } from "vitest";
import { liveGeometryCount } from "@fourjs/geometry";
import { LoadingManager } from "../src/compat/loading-manager.js";
import { GaussianSplatPLYLoader } from "../src/compat/addons/loaders/GaussianSplatPLYLoader.js";
import { KSPLATLoader } from "../src/compat/addons/loaders/KSPLATLoader.js";
import { SPLATLoader } from "../src/compat/addons/loaders/SPLATLoader.js";
import { SPZLoader } from "../src/compat/addons/loaders/SPZLoader.js";

const fixture = (name) =>
  readFileSync(new URL("../../assets/tests/fixtures/" + name, import.meta.url));

function splat() {
  const bytes = new Uint8Array(32);
  const view = new DataView(bytes.buffer);
  [1, 2, 3, 0.25, 0.5, 1].forEach((value, i) =>
    view.setFloat32(i * 4, value, true),
  );
  bytes.set([64, 128, 255, 192, 255, 128, 128, 128], 24);
  return bytes;
}

function spz() {
  const bytes = new Uint8Array(35);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x5053474e, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, 1, true);
  bytes[13] = 4;
  bytes.set([240, 255, 255, 32, 0, 0, 48, 0, 0], 16);
  bytes.set([240, 0, 128, 255, 160, 160, 160, 128, 128, 128], 25);
  return gzipSync(bytes);
}

function gaussianPly() {
  const names = [
    "x",
    "y",
    "z",
    "f_dc_0",
    "f_dc_1",
    "f_dc_2",
    "opacity",
    "scale_0",
    "scale_1",
    "scale_2",
    "rot_0",
    "rot_1",
    "rot_2",
    "rot_3",
  ];
  const header = Buffer.from(
    [
      "ply",
      "format binary_little_endian 1.0",
      "element vertex 1",
      ...names.map((name) => "property float " + name),
      "end_header",
      "",
    ].join("\n"),
  );
  const body = Buffer.alloc(4 * names.length);
  body.writeFloatLE(4, 0);
  body.writeFloatLE(5, 4);
  body.writeFloatLE(6, 8);
  body.writeFloatLE(1, 40);
  return Buffer.concat([header, body]);
}

const ksplat = JSON.parse(fixture("ksplat/level-0.json").toString("utf8"));

it("honors a per-read SPZ v4 stream decoder", async () => {
  const source = new Uint8Array(120);
  const header = new DataView(source.buffer);
  header.setUint32(0, 0x5053474e, true);
  header.setUint32(4, 4, true);
  header.setUint32(8, 1, true);
  source[13] = 4;
  source[15] = 5;
  header.setUint32(16, 20, true);
  const streamSizes = [9, 1, 3, 3, 4];
  streamSizes.forEach((length, index) => {
    header.setBigUint64(20 + 16 * index, BigInt(length), true);
    header.setBigUint64(28 + 16 * index, BigInt(length), true);
  });
  source.set([240, 255, 255, 32, 0, 0, 48, 0, 0, 240], 100);
  const loader = new SPZLoader();
  const defaultDecoder = vi.fn();
  loader.spzOptions = { decompressZstd: defaultDecoder };
  const decompressZstd = vi.fn((bytes) => bytes);
  const geometry = await loader.parseRawSPZV4(source, { decompressZstd });
  try {
    expect(Array.from(geometry.getAttribute("position").array)).toEqual([
      -1, 2, 3,
    ]);
    expect(geometry.getAttribute("color").array[3]).toBe(240);
    expect(defaultDecoder).not.toHaveBeenCalled();
    expect(decompressZstd.mock.calls.map(([bytes]) => bytes.length)).toEqual(
      streamSizes,
    );
  } finally {
    geometry.dispose();
  }
});

it.each([
  ["cloud.splat", SPLATLoader, splat, [1, 2, 3], [64, 128, 255, 192]],
  [
    "cloud.ksplat",
    KSPLATLoader,
    () => fixture("ksplat/level-0.ksplat"),
    ksplat.position,
    ksplat.color,
  ],
  ["cloud.spz", SPZLoader, spz, [-1, 2, 3], undefined],
  ["cloud.ply", GaussianSplatPLYLoader, gaussianPly, [4, 5, 6], undefined],
])(
  "loads and releases the geometry from %s",
  async (url, Loader, body, position, color) => {
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => new Response(body()));
    try {
      const geometry = await new Loader().loadAsync(url);
      try {
        expect(fetch.mock.calls[0][0]).toBe(url);
        expect(
          Array.from(
            geometry.getAttribute("position").array,
            (value) => value + 0,
          ),
        ).toEqual(position);
        const colors = geometry.getAttribute("color").array;
        if (color) expect(Array.from(colors)).toEqual(color);
        else expect(colors[3]).toBe(url.endsWith(".spz") ? 240 : 128);
      } finally {
        geometry.dispose();
      }
      const baseline = liveGeometryCount();
      const manager = new LoadingManager();
      await new Promise((resolve, reject) => {
        manager.onLoad = resolve;
        new Loader(manager).load(url, undefined, undefined, reject);
      });
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(liveGeometryCount()).toBe(baseline);
    } finally {
      fetch.mockRestore();
    }
  },
);
