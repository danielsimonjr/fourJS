import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { decodeFloat16 } from "@fourjs/core";
import { createJxlLoader, type JxlLoaderOptions } from "../src/jxl.js";
import { probeJxlSize } from "../src/jxl-size.js";
import { nativeJxl } from "../src/jxl-native.js";
const file = readFileSync(
  new URL("./fixtures/jxl/linear-rgba.jxl", import.meta.url),
);
const parse = (bytes: Uint8Array, options?: JxlLoaderOptions) =>
  createJxlLoader(options).load(
    new Response(Uint8Array.from(bytes)),
    "sky.jxl",
  );
const expected = [
  0.125, 0.5, 2, 1, 1, 0.75, 0.375, 1, 4, 0.25, 0.5, 1, 0.5, 2, 1, 0.5,
];

it("decodes a libjxl HDR container into straight linear half floats with native row orientation", async () => {
  expect(() => createJxlLoader({ maximumWorkingBytes: 65536 })).toThrow(
    /working-memory/,
  );
  const image = await parse(file);
  expect([
    image.width,
    image.height,
    image.format,
    image.filter,
    image.colorSpace,
  ]).toEqual([2, 2, "rgba16float", "linear", "linear"]);
  expect(Array.from(new Uint16Array(image.data.buffer), decodeFloat16)).toEqual(
    expected,
  );
  await expect(parse(file, { decoder: "native" })).rejects.toThrow(
    /unavailable/,
  );
  await expect(parse(file, { maximumBytes: file.length - 1 })).rejects.toThrow(
    /encoded/,
  );
  await expect(parse(file, { maximumDecodedBytes: 31 })).rejects.toThrow(
    /decoded/,
  );
  await expect(parse(file, { maximumExpansionRatio: 0.001 })).rejects.toThrow(
    /expansion/,
  );
  for (const options of [
    { maximumBytes: -1 },
    { maximumDecodedBytes: 0 },
    { maximumExpansionRatio: NaN },
  ])
    expect(() => createJxlLoader(options)).toThrow(RangeError);
});
function part(type: string, body: Uint8Array, size = body.length + 8) {
  const result = Buffer.alloc(body.length + 8);
  result.writeUInt32BE(size);
  result.write(type, 4);
  result.set(body, 8);
  return result;
}
it("reads raw, extended, unbounded and segmented JPEG XL codestream box headers", async () => {
  const raw = file.subarray(file.indexOf(Buffer.from("jxlc")) + 4);
  expect(probeJxlSize(raw)).toEqual({ width: 2, height: 2 });
  const sig = file.subarray(0, 12);
  const extended = Buffer.alloc(8);
  extended.writeBigUint64BE(BigInt(raw.length + 16));
  for (const parts of [
    [part("jxlc", raw, 0)],
    [part("jxlc", Buffer.concat([extended, raw]), 1)],
    [
      part("jxlp", Buffer.concat([Buffer.alloc(4), raw.subarray(0, 3)])),
      part(
        "jxlp",
        Buffer.concat([Buffer.from([128, 0, 0, 1]), raw.subarray(3)]),
      ),
    ],
  ])
    expect(probeJxlSize(Buffer.concat([sig, ...parts]))).toEqual({
      width: 2,
      height: 2,
    });
  for (const bytes of [
    Buffer.alloc(2),
    Buffer.from([255, 10]),
    sig,
    Buffer.concat([sig, part("jxlc", Buffer.alloc(0), 1)]),
    Buffer.concat([sig, part("jxlc", raw, 7)]),
    Buffer.concat([sig, part("jxlp", Buffer.from([0, 0, 0, 1]))]),
  ])
    expect(() => probeJxlSize(bytes)).toThrow();
  expect(probeJxlSize(Uint8Array.of(255, 10, 65, 0))).toEqual({
    width: 8,
    height: 8,
  });
  await expect(
    parse(raw.subarray(0, 15), { decoder: "portable" }),
  ).rejects.toThrow();
});

it("requires linear float16 canvas data and releases temporary browser resources", async () => {
  const dims = { width: 2, height: 2 },
    bytes = Uint8Array.from(file).buffer;
  const frame = {
    data: new Uint16Array(16),
    colorSpace: "srgb-linear",
    pixelFormat: "rgba-float16",
  };
  const context = {
    globalHDRHeadroom: 0,
    getContextAttributes: () => ({
      colorSpace: "srgb-linear",
      colorType: "float16",
    }),
    drawImage: vi.fn(),
    getImageData: () => frame,
  };
  const canvas = { width: 1, height: 1, getContext: vi.fn(() => context) };
  let width = 2,
    error = false;
  class Image {
    naturalWidth = width;
    naturalHeight = 2;
    decode() {
      return error
        ? Promise.reject(new Error("Unsupported codec"))
        : Promise.resolve();
    }
  }
  vi.stubGlobal("document", { createElement: () => canvas });
  vi.stubGlobal("Image", Image);
  try {
    canvas.getContext.mockImplementationOnce(() => {
      throw new Error("Unknown colour space");
    });
    expect(await nativeJxl(bytes, dims)).toBeUndefined();
    canvas.getContext.mockReturnValueOnce(null!);
    expect(await nativeJxl(bytes, dims)).toBeUndefined();
    error = true;
    expect(await nativeJxl(bytes, dims)).toBeUndefined();
    error = false;
    width = 3;
    await expect(nativeJxl(bytes, dims)).rejects.toThrow(/dimensions/);
    width = 2;
    frame.pixelFormat = "rgba-unorm8";
    expect(await nativeJxl(bytes, dims)).toBeUndefined();
    frame.pixelFormat = "rgba-float16";
    expect((await nativeJxl(bytes, dims))?.pixels.length).toBe(16);
    expect(context.globalHDRHeadroom).toBe(Infinity);
    expect(canvas.width).toBe(0);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("converts wide-gamut primaries to linear sRGB and retains negative components", async () => {
  const image = await parse(
    readFileSync(new URL("./fixtures/jxl/linear-p3.jxl", import.meta.url)),
    { decoder: "portable" },
  );
  const values = Array.from(new Uint16Array(image.data.buffer), decodeFloat16);
  expect(values).toEqual([
    2.44921875, -0.0841064453125, -0.039276123046875, 1, -0.2249755859375,
    1.0419921875, -0.07861328125, 0.25,
  ]);
});

it.each([
  ["pq", 10000 / 203],
  ["hlg", 1000 / 203],
] as const)(
  "maps %s display luminance to 203-nit extended-sRGB reference white",
  async (mode, peak) => {
    const image = await parse(
      readFileSync(
        new URL("./fixtures/jxl/rec2020-" + mode + ".jxl", import.meta.url),
      ),
      { decoder: "portable" },
    );
    const values = Array.from(
      new Uint16Array(image.data.buffer),
      decodeFloat16,
    );
    expect(values[0]).toBeCloseTo(peak, 1);
    expect(values[3]).toBe(1);
    expect(values[12]).toBeCloseTo(mode === "hlg" ? 1 : 4.844, 2);
  },
);
