import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { decodeFloat16, encodeFloat16 } from "@fourjs/core";
import {
  createUltraHdrLoader,
  type UltraHdrLoaderOptions,
} from "../src/ultra-hdr.js";
import { probeJpeg } from "../src/image-probe.js";

const fixture = (file: string) =>
  Uint8Array.from(
    readFileSync(new URL("./fixtures/ultrahdr/" + file, import.meta.url)),
  );
const image = fixture("patches.jpg");
const jpegDecode = (buf: ArrayBuffer) => {
  const size = probeJpeg(buf)!;
  return {
    ...size,
    data: fixture(size.width === 32 ? "base.rgba" : "gain.rgba"),
  };
};
const load = (
  bytes: Uint8Array<ArrayBuffer>,
  options: Partial<UltraHdrLoaderOptions> = {},
) =>
  createUltraHdrLoader({ decodeJpeg: jpegDecode, ...options }).load(
    new Response(bytes),
    "patches.jpg",
  );
const encode = (s: string) => new TextEncoder().encode(s);
function segment(type: number, bytes: Uint8Array) {
  const n = bytes.length + 2;
  return [255, type, n >> 8, n & 255, ...bytes];
}
function pair(packet: number[], width = 1, height = 1) {
  const part = (tags: number[]) => [
    255,
    216,
    ...tags,
    255,
    192,
    0,
    11,
    8,
    height >> 8,
    height & 255,
    width >> 8,
    width & 255,
    1,
    1,
    0x11,
    0,
    255,
    217,
  ];
  return Uint8Array.from([...part([]), ...part(packet)]);
}
const XMP = "http://ns.adobe.com/xap/1.0/\0";
const iso = "urn:iso:std:iso:ts:21496:-1\0";
const xmp = (attrs: string, body = "") =>
  segment(
    225,
    encode(
      XMP +
        '<rdf:Description xmlns:g="http://ns.adobe.com/hdr-gain-map/1.0/" g:Version="1.0" ' +
        attrs +
        ">" +
        body +
        "</rdf:Description>",
    ),
  );
const simple = () => ({
  width: 1,
  height: 1,
  data: Uint8Array.of(128, 128, 128, 255),
});

describe("Ultra HDR", () => {
  it.each(["ISO", "XMP"])(
    "matches independent libultrahdr reference pixels through %s",
    async (mode) => {
      const bytes = image.slice();
      if (mode === "XMP")
        for (let i = 0; i < bytes.length - 5; i++)
          if (bytes[i] === 255 && bytes[i + 1] === 226 && bytes[i + 4] === 117)
            bytes[i + 1] = 239;
      const result = await load(bytes);
      expect(result).toMatchObject({
        width: 32,
        height: 16,
        format: "rgba16float",
        colorSpace: "linear",
      });
      const words = new Uint16Array(result.data.buffer);
      for (const [x, y, reference] of [
        [8, 4, [3.79492, 2.08789, 1.0166]],
        [24, 4, [1.50195, 0.39575, 0.10516]],
        [8, 12, [0.30054, 0.1377, 0.08533]],
        [24, 12, [0.02499, 0.02499, 0.02499]],
      ] as const) {
        for (let c = 0; c < 3; c++)
          expect(
            Math.abs(
              decodeFloat16(words[((15 - y) * 32 + x) * 4 + c]) - reference[c],
            ),
          ).toBeLessThan(0.025);
        expect(words[((15 - y) * 32 + x) * 4 + 3]).toBe(0x3c00);
      }
    },
  );
  it("converts the reference Display P3 radiance to native linear sRGB after applying gain", async () => {
    const result = await load(fixture("p3.jpg"), {
      decodeJpeg(buf) {
        const { width, height } = probeJpeg(buf)!;
        return {
          width,
          height,
          data: fixture(width === 32 ? "p3-base.rgba" : "gain.rgba"),
        };
      },
    });
    const [r, g, b] = [3.7109375, 2.080078125, 1.0322265625];
    const expected = [
      1.22494 * r - 0.22494 * g,
      -0.042057 * r + 1.042057 * g,
      -0.019638 * r - 0.078636 * g + 1.098274 * b,
    ];
    const words = new Uint16Array(result.data.buffer);
    expected.forEach((v, c) =>
      expect(
        Math.abs(decodeFloat16(words[4 * (11 * 32 + 8) + c]) - v),
      ).toBeLessThan(0.04),
    );
  });
  it("validates MPF image offsets, ICC primaries and multi-part profile bounds", async () => {
    const index = (needle: string) => Buffer.from(image).indexOf(needle);
    const mpf = index("MPF\0") + 4,
      icc = index("ICC_PROFILE\0");
    for (const [offset, bytes] of [
      [mpf, [0, 0]],
      [mpf + 4, [255, 255, 255, 255]],
      [mpf + 8, [255, 255]],
      [mpf + 34, [0, 8]],
      [mpf + 36, [0, 0, 0, 1]],
      [mpf + 40, [255, 255, 255, 255]],
      [mpf + 50 + 24, [0, 0, 0, 1]],
      [mpf + 50 + 20, [0, 0, 0, 4]],
      [icc + 12, [0]],
      [icc + 13, [2]],
      [icc + 14 + 16, [0, 0, 0, 0]],
      [icc + 14 + 128, [255, 255, 255, 255]],
      [icc + 14 + 144, [0, 0, 0, 0]],
      [icc + 14 + 148, [255, 255, 255, 255]],
    ] as const) {
      const corrupt = image.slice();
      corrupt.set(bytes, offset);
      await expect(load(corrupt)).rejects.toThrow();
    }
    const missing = pair(segment(226, encode("MPF\0")));
    // Index markers only carry offsets in the primary JPEG.
    await expect(load(missing)).rejects.toThrow(/metadata/);
  });
  it.each(["ISO", "XMP", "HLG"])(
    "matches libavif reverse gain-map radiance with %s",
    async (mode) => {
      const bytes = fixture("reverse-pq.jpg");
      if (mode === "XMP")
        for (let i = 0; i < bytes.length - 5; i++)
          if (bytes[i] === 255 && bytes[i + 1] === 226 && bytes[i + 4] === 117)
            bytes[i + 1] = 239;
      if (mode === "HLG")
        bytes[Buffer.from(bytes).lastIndexOf("cicp") + 9] = 18;
      const expected =
        mode === "HLG"
          ? [
              [0.11546, 0.16664, 0.15214, 0.0633],
              [0.24669, 0.24229, 0.18432, 0.0633],
              [0.50831, 0.34976, 0.22193, 0.0633],
              [1.01766, 0.48655, 0.2518, 0.04767],
            ]
          : [
              [0.6077, 0.54135, 0.27745, 0.04125],
              [1.23129, 0.77488, 0.33354, 0.04125],
              [2.4782, 1.10155, 0.3999, 0.04125],
              [4.97619, 1.55742, 0.46339, 0.02574],
            ];
      for (const [h, displayBoost] of [1, 2, 4, Infinity].entries()) {
        let isBase = true;
        const result = await load(bytes, {
          displayBoost,
          decodeJpeg() {
            const patches = isBase ? [192, 160, 128, 64] : [255, 128, 64, 0];
            isBase = false;
            const data = new Uint8Array(32 * 16 * 4);
            for (let y = 0; y < 16; y++)
              for (let x = 0; x < 32; x++) {
                const at = 4 * (y * 32 + x),
                  v = patches[(y >> 3) * 2 + (x >> 4)];
                data.set([v, v, v, 255], at);
              }
            return { width: 32, height: 16, data };
          },
        });
        const words = new Uint16Array(result.data.buffer);
        [
          [8, 4],
          [24, 4],
          [8, 12],
          [24, 12],
        ].forEach(([x, y], i) => {
          expect(
            Math.abs(
              decodeFloat16(words[4 * ((15 - y) * 32 + x)]) - expected[h][i],
            ),
          ).toBeLessThan(0.025);
        });
      }
    },
  );
  it("refuses invalid ICC CICP transfer or range and accepts a linear base", async () => {
    const bytes = fixture("reverse-pq.jpg");
    const tag = Buffer.from(bytes).lastIndexOf("cicp");
    bytes[tag + 11] = 0;
    await expect(load(bytes)).rejects.toThrow(/CICP/);
    bytes[tag + 11] = 1;
    bytes[tag + 9] = 255;
    await expect(load(bytes)).rejects.toThrow(/transfer/);
    bytes[tag + 9] = 8;
    const result = await load(bytes, {
      decodeJpeg: () => ({
        width: 32,
        height: 16,
        data: new Uint8Array(32 * 16 * 4).fill(128),
      }),
    });
    expect(decodeFloat16(new Uint16Array(result.data.buffer)[0])).toBeCloseTo(
      128 / 255,
      3,
    );
  });
  it("retains equal-headroom ISO base samples despite unequal offsets", async () => {
    const bytes = fixture("reverse-pq.jpg");
    const payload = Buffer.from(bytes).lastIndexOf(iso) + iso.length;
    // The fixture's first unsigned rational is base headroom; match its zero alternate.
    new DataView(bytes.buffer).setUint32(payload + 5, 0);
    const tex = await load(bytes, {
      displayBoost: 1,
      decodeJpeg: () => ({
        width: 32,
        height: 16,
        data: new Uint8Array(32 * 16 * 4).fill(192),
      }),
    });
    expect(decodeFloat16(new Uint16Array(tex.data.buffer)[0])).toBeCloseTo(
      4.98,
      1,
    );
    await expect(
      load(pair(xmp('g:HDRCapacityMax="0"')), { decodeJpeg: simple }),
    ).rejects.toThrow(/headroom/);
  });
  it("adapts linear display headroom and handles RDF channel arrays", async () => {
    const bytes = pair(
      xmp(
        'g:OffsetSDR="0" g:OffsetHDR="0"',
        "<g:GainMapMax><rdf:Seq><rdf:li>2</rdf:li><rdf:li>1</rdf:li><rdf:li>0</rdf:li></rdf:Seq></g:GainMapMax>",
      ),
    );
    const samples = async (boost: number) =>
      Array.from(
        new Uint16Array(
          (await load(bytes, { decodeJpeg: simple, displayBoost: boost })).data
            .buffer,
        ),
        decodeFloat16,
      );
    const full = await samples(2),
      base = await samples(1),
      half = await samples(Math.SQRT2);
    expect(full[0]).toBeCloseTo(0.433, 2);
    expect(full[1]).toBeCloseTo(0.306, 2);
    expect(full[2]).toBeCloseTo(0.216, 2);
    expect(base[0]).toBeCloseTo(base[2], 4);
    expect(half[0]).toBeCloseTo(full[1], 3);
  });
  it("reads three-channel ISO rationals with separate denominators", async () => {
    const packet = [...encode(iso), 0, 0, 0, 0, 192];
    const u32 = (n: number) =>
      packet.push(n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
    for (const v of [0, 1, 2, 1]) u32(v);
    for (const max of [2, 1, 0])
      for (const v of [0, 1, max, 1, 1, 1, 0, 1, 0, 1]) u32(v);
    const result = await load(pair(segment(226, Uint8Array.from(packet))), {
      decodeJpeg: simple,
    });
    expect(
      Array.from(new Uint16Array(result.data.buffer), decodeFloat16)[0],
    ).toBeCloseTo(0.433, 2);
  });
  it("rejects malformed markers, metadata, dimensions and decoder output before allocating the texture", async () => {
    const decode = vi.fn(simple);
    for (const bytes of [
      Uint8Array.of(0),
      Uint8Array.of(255, 216, 0),
      Uint8Array.of(255, 216, 255, 225, 0, 7),
      pair([]),
      pair(segment(226, encode(iso))),
      pair(segment(226, Uint8Array.from([...encode(iso), 0, 0, 0, 0, 8]))),
      pair(xmp('g:Gamma="0"')),
      pair(xmp('g:GainMapMax="NaN"')),
      pair(xmp(""), 0, 1),
      image.subarray(0, image.length - 1),
    ])
      await expect(load(bytes, { decodeJpeg: decode })).rejects.toThrow();
    await expect(
      load(image, { maximumBytes: 100, decodeJpeg: decode }),
    ).rejects.toThrow(/maximumBytes/);
    await expect(
      load(image, { maximumDecodedBytes: 100, decodeJpeg: decode }),
    ).rejects.toThrow(/budget/);
    expect(decode).not.toHaveBeenCalled();
    await expect(load(image, { decodeJpeg: simple })).rejects.toThrow(
      /inconsistent/,
    );
    expect(() =>
      createUltraHdrLoader({ decodeJpeg: simple, displayBoost: 0.5 }),
    ).toThrow(RangeError);
  });
});

it("returns unrounded float32 radiance and charges its full storage before decoding the JPEGs", async () => {
  const bytes = image.buffer;
  const floatBudget = 32 * 16 * 20 + fixture("gain.rgba").byteLength;
  const decode = vi.fn(jpegDecode);
  const options = {
    decodeJpeg: decode,
    sampleType: "float" as const,
    maximumDecodedBytes: floatBudget,
  };
  await expect(
    createUltraHdrLoader({
      ...options,
      maximumDecodedBytes: floatBudget - 1,
    }).parse(bytes),
  ).rejects.toThrow(/byte budget/);
  await expect(
    createUltraHdrLoader({ ...options, maximumBytes: 1 }).parse(bytes),
  ).rejects.toThrow(/maximumBytes/);
  expect(decode).not.toHaveBeenCalled();
  const loader = createUltraHdrLoader(options);
  const float = await loader.parse(bytes);
  const half = await createUltraHdrLoader({ decodeJpeg: jpegDecode }).parse(
    bytes,
  );
  expect(float.format).toBe("rgba32float");
  expect(float.data).toBeInstanceOf(Float32Array);
  expect(float.data.byteLength).toBe(32 * 16 * 16);
  expect(Uint16Array.from(float.data, encodeFloat16)).toEqual(
    new Uint16Array(half.data.buffer),
  );
  expect(float.data.some((v) => v !== decodeFloat16(encodeFloat16(v)))).toBe(
    true,
  );
  expect(
    (await loader.load(new Response(bytes), "from-network.jpg")).data,
  ).toEqual(float.data);
  expect(() =>
    createUltraHdrLoader({ ...options, sampleType: "bad" as "float" }),
  ).toThrow(/sample type/);
});
