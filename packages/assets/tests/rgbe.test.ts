import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";
import {
  AssetManager,
  createRgbeLoader,
  exportRgbe,
  equirectangularToCube,
  type RgbeLoaderOptions,
} from "../src/index.js";

function image(
  dimensions: string,
  pixels: number[],
  metadata = "FORMAT=32-bit_rle_rgbe",
) {
  const header = new TextEncoder().encode(
    "#?RADIANCE\r\n" + metadata + "\r\n\r\n" + dimensions + "\r\n",
  );
  const bytes = new Uint8Array(header.length + pixels.length);
  bytes.set(header);
  bytes.set(pixels, header.length);
  return bytes.buffer;
}
const load = (bytes: ArrayBuffer, options?: RgbeLoaderOptions) =>
  createRgbeLoader(options).load(new Response(bytes), "env.hdr");

it("matches every float of the independent Three.js r187 Radiance fixture", async () => {
  const bytes = readFileSync(
    new URL("./fixtures/venice-sunset-rows.hdr", import.meta.url),
  );
  const manager = new AssetManager({
    fetch: () => Promise.resolve(new Response(Uint8Array.from(bytes).buffer)),
  });
  const loader = createRgbeLoader();
  const asset = await manager.load("venice.hdr", loader);
  expect([asset.width, asset.height, asset.colorSpace]).toEqual([
    1024,
    2,
    "linear",
  ]);
  const out = Buffer.alloc(asset.data.length * 4);
  asset.data.forEach((v, i) => out.writeFloatLE(v, 4 * i));
  expect(createHash("sha256").update(out).digest("hex")).toBe(
    "8636cf0d5bca51929c7949020273e1fa9c38d02e2a0894e4f74770d933691c31",
  );
  expect(Math.max(...asset.data)).toBeCloseTo(7.090196);
  manager.release("venice.hdr", loader);
  manager.dispose();
});

it("decodes old multi-byte RGBE repeats, metadata and the zero exponent", async () => {
  const asset = await load(
    image(
      "+Y 1 +X 258",
      [255, 128, 0, 130, 1, 1, 1, 0, 1, 1, 1, 1, 42, 69, 0, 0],
      "FORMAT=32-bit_rle_rgbe\nEXPOSURE=2\nEXPOSURE=.25\nGAMMA=2.2",
    ),
  );
  expect(asset.exposure).toBe(0.5);
  expect(asset.gamma).toBe(2.2);
  expect(asset.data[0]).toBe(4);
  expect(asset.data[1024]).toBe(4);
  expect([...asset.data.slice(-4)]).toEqual([0, 0, 0, 1]);
});

it("maps both axis permutations and all direction signs into bottom-row-first texels", async () => {
  for (const major of ["X", "Y"])
    for (const a of ["+", "-"])
      for (const b of ["+", "-"]) {
        const pixels: number[] = [];
        for (let i = 0; i < 2; i++)
          for (let j = 0; j < 2; j++) {
            const outer = a === "+" ? i : 1 - i,
              inner = b === "+" ? j : 1 - j;
            const x = major === "X" ? outer : inner,
              y = major === "X" ? inner : outer;
            pixels.push(x + 2 * y, 0, 0, 128);
          }
        const output = await load(
          image(
            a + major + " 2 " + b + (major === "X" ? "Y" : "X") + " 2",
            pixels,
          ),
        );
        expect(
          [...output.data.filter((_, i) => i % 4 === 0)].map((v) =>
            Math.round(v * 255),
          ),
        ).toEqual([0, 1, 2, 3]);
      }
});

const rle = [2, 2, 0, 8, 8, 0, 1, 2, 3, 4, 5, 6, 7, 136, 16, 136, 32, 136, 130];
it("reads literal and run packets and counts both destination and scanline scratch against the byte limit", async () => {
  const body = image("-Y 1 +X 8", rle);
  const asset = await load(body, { maximumDecodedBytes: 160 });
  expect(asset.data[28]).toBeCloseTo((7 * 4) / 255);
  await expect(load(body, { maximumDecodedBytes: 159 })).rejects.toThrow(
    /maximumDecodedBytes/,
  );
  await expect(load(body, { maximumBytes: 4 })).rejects.toThrow(/maximumBytes/);
  expect(() => createRgbeLoader({ maximumDecodedBytes: Infinity })).toThrow();
});
it.each([
  image("-Y 1 +X 8", [2, 2, 0, 7, ...rle.slice(4)]),
  image("-Y 1 +X 8", [2, 2, 0, 8, 137, 1]),
  image("-Y 1 +X 8", [2, 2, 0, 8, 0]),
  image("-Y 1 +X 8", rle.slice(0, -1)),
  image("-Y 2 +X 8", rle),
  image("-Y 1 +X 1", [1, 1, 1, 2]),
  image("-Y 1 +X 2", [5, 0, 0, 128, 1, 1, 1, 2]),
  image("-Y 1 +X 1", [0, 0, 0, 0, 2]),
  image("-Y 1 +Y 9", []),
  image("-Y 1 +X 9", [], "FORMAT=32-bit_rle_xyze"),
  image("-Y 1000000000 +X 1000000000", []),
  image("-Y 1 +X 1", [], "FORMAT=32-bit_rle_rgbe\nGAMMA=-1"),
])("rejects malformed Radiance payload %#", async (bytes) => {
  await expect(load(bytes)).rejects.toThrow();
});

it("converts unclamped spherical radiance to six filtered faces in native sampler orientation", () => {
  const width = 128,
    height = 64,
    data = new Float32Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const lat = ((y + 0.5) / height - 0.5) * Math.PI,
        lon = ((x + 0.5) / width - 0.5) * 2 * Math.PI;
      data.set(
        [
          2 + Math.cos(lat) * Math.cos(lon),
          2 + Math.sin(lat),
          2 + Math.cos(lat) * Math.sin(lon),
          1,
        ],
        4 * (width * y + x),
      );
    }
  const cube = equirectangularToCube({ width, height, data }, { faceSize: 3 });
  expect([cube.dimension, cube.format, cube.colorSpace, cube.depth]).toEqual([
    "cube",
    "rgba32float",
    "linear",
    6,
  ]);
  const axes = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
  ];
  for (let face = 0; face < 6; face++) {
    for (let c = 0; c < 3; c++)
      expect(cube.data[(face * 9 + 4) * 4 + c]).toBeCloseTo(
        2 + axes[face][c],
        1,
      );
    expect(cube.data[(face * 9 + 4) * 4 + 3]).toBe(1);
  }
  // +X face: increasing s points toward -Z, increasing t points toward -Y.
  expect(cube.data[4 * 3 + 2]).toBeGreaterThan(cube.data[4 * 5 + 2]);
  expect(cube.data[4 * 1 + 1]).toBeGreaterThan(cube.data[4 * 7 + 1]);
  const constant = equirectangularToCube({
    width: 1,
    height: 1,
    data: new Float32Array([99, 4, 0.5, 1]),
  });
  expect([...constant.data]).toEqual(Array(6).fill([99, 4, 0.5, 1]).flat());
  expect(() =>
    equirectangularToCube(
      { width, height, data },
      { faceSize: 3, maximumDecodedBytes: 863 },
    ),
  ).toThrow(/budget/);
  expect(() => equirectangularToCube({ width: 1, height: 1, data })).toThrow(
    /panorama/,
  );
});

it("resamples float32 panoramas from another realm", () => {
  const data = runInNewContext("Float32Array.of(3, 4, 5, 1)") as Float32Array;
  const cube = equirectangularToCube({ width: 1, height: 1, data });
  expect([...cube.data]).toEqual(Array(6).fill([3, 4, 5, 1]).flat());
});

it("exports linear HDR rows, metadata and run and literal packets", async () => {
  for (const width of [1, 7, 8, 127, 129, 513, 32768]) {
    const data = new Float32Array(width * 2 * 4);
    for (let i = 0; i < data.length; i += 4) {
      data[i] = (i % 41) / 8;
      data[i + 1] = i < width * 4 ? 2 : 8;
      data[i + 2] = Math.floor(i / 36) % 3;
    }
    data.fill(0, 0, 4);
    const bytes = exportRgbe({
      width,
      height: 2,
      data,
      exposure: 2,
      gamma: 1.5,
    });
    const result = await load(bytes.buffer);
    expect([
      result.width,
      result.height,
      result.exposure,
      result.gamma,
    ]).toEqual([width, 2, 2, 1.5]);
    let maxError = 0;
    for (let i = 0; i < data.length; i++)
      maxError = Math.max(
        maxError,
        Math.abs(result.data[i] - (i % 4 === 3 ? 1 : data[i])),
      );
    expect(maxError).toBeLessThan(8 / 255);
  }
});

it("rejects invalid RGBE source dimensions, metadata and unrepresentable colors", () => {
  const source = { width: 1, height: 1, data: new Float32Array(4) };
  for (const change of [
    { width: 0 },
    { height: 0.2 },
    { width: 2 },
    { exposure: 0 },
    { gamma: Infinity },
  ])
    expect(() => exportRgbe({ ...source, ...change })).toThrow(RangeError);
  for (const color of [-1, NaN, Infinity, 2 ** 128]) {
    source.data[0] = color;
    expect(() => exportRgbe(source)).toThrow(RangeError);
  }
});
