import { createImageLutLoader } from "../src/image-lut.js";
import {
  createCubeLutLoader,
  create3dlLutLoader,
  sampleCubeLut,
  cubeLutTextureSource,
} from "../src/cube-lut.js";
import { isFourError } from "@fourjs/core";
import { describe, expect, it, vi } from "vitest";

import { registerBoundedImageDecoder } from "../src/image-memory.js";

import {
  AssetManager,
  DEFAULT_MAXIMUM_DECODED_BYTES,
  DEFAULT_MAXIMUM_EXPANSION_RATIO,
  TextureAsset,
  createTextureLoader,
  createTgaTextureLoader,
  type DecodedTexels,
  type FetchResponse,
  type TextureLoaderOptions,
} from "../src/index.js";

/** A response whose body is `bytes`. */
function bytesResponse(bytes: Uint8Array): FetchResponse {
  const buffer = bytes.slice().buffer;
  return {
    ok: true,
    status: 200,
    text: () => Promise.reject(new Error("not text")),
    json: () => Promise.reject(new Error("not json")),
    arrayBuffer: () => Promise.resolve(buffer),
  };
}

function fetchOf(bytes: Uint8Array): () => Promise<FetchResponse> {
  return () => Promise.resolve(bytesResponse(bytes));
}

/** An `n`-texel row of one colour. */
function row(value: number, texels: number): number[] {
  return Array.from({ length: texels * 4 }, () => value);
}

/** A 1 × 2 image: top row 200, bottom row 100 — top row first, as codecs do. */
const TWO_ROWS: DecodedTexels = {
  width: 1,
  height: 2,
  data: new Uint8Array([...row(200, 1), ...row(100, 1)]),
};

const ENCODED = new Uint8Array([1, 2, 3, 4]);

describe("createTextureLoader", () => {
  it("flips rows so row 0 is the bottom one (§7a)", async () => {
    const assets = new AssetManager({ fetch: fetchOf(ENCODED) });
    const loader = createTextureLoader({ decode: () => TWO_ROWS });
    const asset = await assets.load("/t.png", loader);
    expect([...asset.data]).toEqual([...row(100, 1), ...row(200, 1)]);
    expect(asset.width).toBe(1);
    expect(asset.height).toBe(2);
  });

  it("leaves rows alone when the decoder already flipped", async () => {
    const assets = new AssetManager({ fetch: fetchOf(ENCODED) });
    const loader = createTextureLoader({
      decode: () => TWO_ROWS,
      flipY: false,
    });
    const asset = await assets.load("/t.png", loader);
    expect([...asset.data]).toEqual([...TWO_ROWS.data]);
  });

  it("carries the §77/§60a sampler metadata onto the result", async () => {
    const assets = new AssetManager({ fetch: fetchOf(ENCODED) });
    const loader = createTextureLoader({
      decode: () => TWO_ROWS,
      colorSpace: "srgb",
      filter: "nearest",
      wrap: "repeat",
      name: "png",
    });
    const asset = await assets.load("/t.png", loader);
    expect(asset.colorSpace).toBe("srgb");
    expect(asset.filter).toBe("nearest");
    expect(asset.wrap).toBe("repeat");
    expect(loader.name).toBe("png");

    const bare = createTextureLoader({ decode: () => TWO_ROWS });
    const plain = await assets.load("/t2.png", bare);
    expect(plain.colorSpace).toBeUndefined();
    expect(plain.filter).toBeUndefined();
    expect(plain.wrap).toBeUndefined();
    expect(bare.name).toBe("texture");
  });

  it("awaits an async decoder", async () => {
    const assets = new AssetManager({ fetch: fetchOf(ENCODED) });
    const loader = createTextureLoader({
      decode: () => Promise.resolve(TWO_ROWS),
      flipY: false,
    });
    await expect(assets.load("/t.png", loader)).resolves.toBeInstanceOf(
      TextureAsset,
    );
  });

  it("refuses dimensions and byte counts that do not agree (§85, §77)", async () => {
    const assets = new AssetManager({ fetch: fetchOf(ENCODED) });
    const zero = createTextureLoader({
      decode: () => ({ width: 0, height: 1, data: new Uint8Array(0) }),
    });
    await expect(assets.load("/a.png", zero)).rejects.toThrow(
      /needs finite integer dimensions/,
    );

    const fractional = createTextureLoader({
      decode: () => ({ width: 1.5, height: 1, data: new Uint8Array(4) }),
    });
    await expect(assets.load("/b.png", fractional)).rejects.toThrow(
      /needs finite integer dimensions/,
    );

    const short = createTextureLoader({
      decode: () => ({ width: 2, height: 2, data: new Uint8Array(4) }),
    });
    await expect(assets.load("/c.png", short)).rejects.toThrow(
      /which needs 16/,
    );
  });
});

describe("§96 decompression limits", () => {
  it("refuses an over-budget decode after the fact", async () => {
    const assets = new AssetManager({ fetch: fetchOf(ENCODED) });
    const loader = createTextureLoader({
      decode: () => ({ width: 2, height: 2, data: new Uint8Array(16) }),
      maximumDecodedBytes: 8,
      maximumExpansionRatio: Number.POSITIVE_INFINITY,
    });
    try {
      await assets.load("/bomb.png", loader);
      throw new Error("expected a rejection");
    } catch (error) {
      expect(isFourError(error) && error.context).toMatchObject({
        limitName: "maximumDecodedBytes",
        limit: 8,
        observed: 16,
        stage: "decode",
      });
    }
  });

  it("refuses an over-budget expansion ratio, which the absolute bound misses", async () => {
    const assets = new AssetManager({ fetch: fetchOf(ENCODED) });
    const loader = createTextureLoader({
      // 4 encoded bytes → 16 decoded: a ratio of 4.
      decode: () => ({ width: 2, height: 2, data: new Uint8Array(16) }),
      maximumExpansionRatio: 2,
    });
    try {
      await assets.load("/bomb.png", loader);
      throw new Error("expected a rejection");
    } catch (error) {
      expect(isFourError(error) && error.context).toMatchObject({
        limitName: "maximumExpansionRatio",
        limit: 2,
        observed: 4,
      });
    }
  });

  it("refuses before decoding when a probe reads the header", async () => {
    let decoded = 0;
    const assets = new AssetManager({ fetch: fetchOf(ENCODED) });
    const loader = createTextureLoader({
      probe: () => ({ width: 30_000, height: 30_000 }),
      decode: () => {
        decoded += 1;
        return { width: 1, height: 1, data: new Uint8Array(4) };
      },
      maximumExpansionRatio: Number.POSITIVE_INFINITY,
    });
    try {
      await assets.load("/bomb.png", loader);
      throw new Error("expected a rejection");
    } catch (error) {
      expect(isFourError(error) && error.context).toMatchObject({
        limitName: "maximumDecodedBytes",
        stage: "probe",
      });
    }
    expect(decoded).toBe(0);
  });

  it("treats an unrecognised probe as unknown, not as fine", async () => {
    const assets = new AssetManager({ fetch: fetchOf(ENCODED) });
    const loader = createTextureLoader({
      probe: () => undefined,
      decode: () => ({ width: 2, height: 2, data: new Uint8Array(16) }),
      maximumDecodedBytes: 8,
    });
    await expect(assets.load("/bomb.png", loader)).rejects.toThrow(
      /over the 8 limit/,
    );
  });

  it("takes no ratio against an empty body, and allows opting out", async () => {
    const assets = new AssetManager({ fetch: fetchOf(new Uint8Array(0)) });
    const loader = createTextureLoader({
      decode: () => ({ width: 1, height: 1, data: new Uint8Array(4) }),
      maximumExpansionRatio: 1,
    });
    await expect(assets.load("/empty.png", loader)).resolves.toBeInstanceOf(
      TextureAsset,
    );

    const unlimited = createTextureLoader({
      decode: () => ({ width: 2, height: 2, data: new Uint8Array(16) }),
      maximumDecodedBytes: Number.POSITIVE_INFINITY,
      maximumExpansionRatio: Number.POSITIVE_INFINITY,
    });
    const big = new AssetManager({ fetch: fetchOf(ENCODED) });
    await expect(big.load("/x.png", unlimited)).resolves.toBeInstanceOf(
      TextureAsset,
    );
  });

  it("refuses a non-positive limit at construction", () => {
    const decode = (): DecodedTexels => TWO_ROWS;
    expect(() =>
      createTextureLoader({ decode, maximumDecodedBytes: 0 }),
    ).toThrow(/maximumDecodedBytes must be greater than zero/);
    expect(() =>
      createTextureLoader({ decode, maximumExpansionRatio: Number.NaN }),
    ).toThrow(/maximumExpansionRatio must be greater than zero/);
  });

  it("defaults to a 4096² image and a 1000× expansion", () => {
    expect(DEFAULT_MAXIMUM_DECODED_BYTES).toBe(4096 * 4096 * 4);
    expect(DEFAULT_MAXIMUM_EXPANSION_RATIO).toBe(1000);
  });
});

describe("§96 strict image memory", () => {
  it.each(["probe", "decode"] as const)(
    "preserves the expansion limit when the %s transfers the input",
    async (stage) => {
      const detach = (data: ArrayBuffer): void => {
        structuredClone(data, { transfer: [data] });
      };
      const decode = vi.fn((data: ArrayBuffer) => {
        if (stage === "decode") detach(data);
        return { width: 2, height: 2, data: new Uint8Array(16) };
      });
      const loader = createTextureLoader({
        decode,
        probe: (data) => {
          if (stage === "probe") detach(data);
          return undefined;
        },
        maximumExpansionRatio: 2,
      });
      await expect(
        loader.load(bytesResponse(ENCODED), "/transfer.png"),
      ).rejects.toMatchObject({
        context: {
          url: "/transfer.png",
          limitName: "maximumExpansionRatio",
          observed: 4,
          stage: "decode",
        },
      });
      expect(decode).toHaveBeenCalledOnce();
    },
  );

  it("refuses platform callbacks before decoding, even with a probe", () => {
    const decode = vi.fn(() => TWO_ROWS);
    expect(() =>
      createTextureLoader({
        decode,
        probe: () => ({ width: 1, height: 2 }),
        maximumWorkingBytes: 65_536,
      }),
    ).toThrow(/no enforceable/);
    expect(decode).not.toHaveBeenCalled();
  });

  it("uses the registered capability and snapshots options against replacement", async () => {
    const decode = registerBoundedImageDecoder(() => TWO_ROWS, 65_536);
    const unsafe = vi.fn(() => TWO_ROWS);
    const options: TextureLoaderOptions = {
      decode,
      maximumWorkingBytes: 65_536,
    };
    const loader = createTextureLoader(options);
    Object.assign(options, { decode: unsafe, maximumWorkingBytes: undefined });
    const asset = await loader.load(bytesResponse(ENCODED), "/safe.png");
    expect(asset.data).toEqual(
      new Uint8Array([...row(100, 1), ...row(200, 1)]),
    );
    expect(unsafe).not.toHaveBeenCalled();
  });

  it("refuses an unknown required probe before invoking the decoder", async () => {
    const decode = vi.fn(() => TWO_ROWS);
    const loader = createTextureLoader({ decode, requireProbe: true });
    await expect(loader.load(bytesResponse(ENCODED), "/x")).rejects.toThrow(
      /recognized dimension probe/,
    );
    expect(decode).not.toHaveBeenCalled();
  });

  it.each([
    { width: NaN, height: 1 },
    { width: 0, height: 1 },
    { width: 1, height: Infinity },
    { width: 1, height: -1 },
    { width: Number.MAX_SAFE_INTEGER, height: 2 },
  ])("refuses unsafe probe dimensions %o", async (dimensions) => {
    const decode = vi.fn(() => TWO_ROWS);
    const loader = createTextureLoader({ decode, probe: () => dimensions });
    await expect(loader.load(bytesResponse(ENCODED), "/x")).rejects.toThrow(
      /probe returned invalid dimensions/,
    );
    expect(decode).not.toHaveBeenCalled();
  });

  it("accepts a recognized required probe and validates returned buffer storage", async () => {
    const loader = createTextureLoader({
      decode: () => TWO_ROWS,
      probe: () => ({ width: 1, height: 2 }),
      requireProbe: true,
    });
    await expect(
      loader.load(bytesResponse(ENCODED), "/x"),
    ).resolves.toBeInstanceOf(TextureAsset);
    const oversized = createTextureLoader({
      decode: () => ({
        width: 1,
        height: 1,
        data: new Uint8Array(128).subarray(0, 4),
      }),
      flipY: false,
      maximumDecodedBytes: 4,
    });
    await expect(oversized.load(bytesResponse(ENCODED), "/x")).rejects.toThrow(
      /over the 4 limit/,
    );
    const forged = createTextureLoader({
      decode: () => ({
        width: 1,
        height: 1,
        data: [1, 2, 3, 4] as unknown as Uint8Array,
      }),
    });
    await expect(forged.load(bytesResponse(ENCODED), "/x")).rejects.toThrow(
      /Uint8Array/,
    );
  });

  it("refuses unsafe decoded products even when limits are disabled", async () => {
    const loader = createTextureLoader({
      decode: () => ({
        width: Number.MAX_SAFE_INTEGER,
        height: 2,
        data: new Uint8Array(4),
      }),
      maximumDecodedBytes: Infinity,
      maximumExpansionRatio: Infinity,
    });
    await expect(loader.load(bytesResponse(ENCODED), "/x")).rejects.toThrow(
      /finite integer dimensions/,
    );
  });
});

describe("TextureAsset", () => {
  it("releases its texels once, and reports an empty source afterwards (§83)", async () => {
    const assets = new AssetManager({ fetch: fetchOf(ENCODED) });
    const loader = createTextureLoader({ decode: () => TWO_ROWS });
    const asset = await assets.load("/t.png", loader);
    expect(asset.isDisposed).toBe(false);

    // The manager disposes on the last release (§83).
    assets.release("/t.png", loader);
    expect(asset.isDisposed).toBe(true);
    expect(asset.width).toBe(1);
    expect(asset.height).toBe(1);
    expect(asset.data).toHaveLength(4);

    asset.dispose();
    expect(asset.isDisposed).toBe(true);
  });
});

describe("TGA textures", () => {
  /** Builds an on-disk TGA header and payload. */
  function tga(
    type: number,
    depth: number,
    descriptor: number,
    width: number,
    height: number,
    payload: number[],
    palette = false,
  ) {
    const header = [
      0,
      Number(palette),
      type,
      palette ? 7 : 0,
      0,
      Number(palette),
      0,
      palette ? 24 : 0,
      0,
      0,
      0,
      0,
      width & 255,
      width >> 8,
      height & 255,
      height >> 8,
      depth,
      descriptor,
    ];
    return new Uint8Array([...header, ...payload]);
  }
  /** Loads test bytes through the public asset manager. */
  function load(bytes: Uint8Array, maximumDecodedBytes?: number) {
    return new AssetManager({ fetch: fetchOf(bytes) }).load(
      "native.tga",
      createTgaTextureLoader({ maximumDecodedBytes }),
    );
  }
  it("maps all four file origins to bottom-first native RGBA rows", async () => {
    for (const origin of [0, 16, 32, 48]) {
      const pixels = [1, 2, 3, 4].map(
        (_, i) =>
          1 +
          (origin & 16 ? 1 - (i % 2) : i % 2) +
          2 * (origin & 32 ? 1 - Math.floor(i / 2) : Math.floor(i / 2)),
      );
      const asset = await load(
        tga(
          2,
          24,
          origin,
          2,
          2,
          pixels.flatMap((v) => [0, 0, v]),
        ),
      );
      expect([...asset.data]).toEqual([
        1, 0, 0, 255, 2, 0, 0, 255, 3, 0, 0, 255, 4, 0, 0, 255,
      ]);
    }
  });
  it("combines raw and repeated packets and preserves grayscale alpha", async () => {
    expect([
      ...(await load(tga(11, 16, 8, 3, 1, [128 + 1, 90, 120, 0, 50, 40]))).data,
    ]).toEqual([90, 90, 90, 120, 90, 90, 90, 120, 50, 50, 50, 40]);
    expect([...(await load(tga(3, 8, 0, 1, 1, [31]))).data]).toEqual([
      31, 31, 31, 255,
    ]);
  });
  it("reads palette origin, 8- and 16-bit indices and native alpha formats", async () => {
    for (const depth of [8, 16]) {
      expect([
        ...(
          await load(
            tga(
              9,
              depth,
              0,
              1,
              1,
              [33, 22, 11, 128, 7, ...(depth === 16 ? [0] : [])],
              true,
            ),
          )
        ).data,
      ]).toEqual([11, 22, 33, 255]);
    }
    expect([
      ...(await load(tga(2, 16, 1, 2, 1, [0, 124, 31, 128]))).data,
    ]).toEqual([255, 0, 0, 0, 0, 0, 255, 255]);
    expect([
      ...(await load(tga(2, 32, 8, 1, 1, [33, 22, 11, 77]))).data,
    ]).toEqual([11, 22, 33, 77]);
  });
  it("rejects truncated headers or packets, overruns, unknown formats, invalid palette indices and oversized images", async () => {
    for (const bytes of [
      new Uint8Array(12),
      tga(10, 24, 0, 1, 1, [129, 0, 0, 0]),
      tga(2, 24, 0, 1, 1, [0]),
      tga(5, 8, 0, 1, 1, [0]),
      tga(1, 8, 0, 1, 1, [0, 0, 0, 8], true),
      tga(2, 24, 0, 300, 300, []),
    ])
      await expect(load(bytes, 1024)).rejects.toThrow();
  });
});

describe("3D .cube color-grading tables", () => {
  const rows = Array.from({ length: 8 }, (_, i) =>
    [2 * (i & 1), (i >> 1) & 1, -((i >> 2) & 1)].join(" "),
  ).join("\n");
  const load = (text: string) =>
    createCubeLutLoader().load(new Response(text), "grade.cube");
  it("keeps authored domain and float range, with red varying fastest", async () => {
    const lut = await load(
      '# file\r\nTITLE "A # B" # title\nDOMAIN_MIN -1 0 1\nDOMAIN_MAX 1 2 5\nLUT_3D_SIZE 2\n' +
        rows,
    );
    expect(lut.title).toBe("A # B");
    const out = new Float32Array(3);
    expect(sampleCubeLut(lut, [0, 0.5, 4], out)).toBe(out);
    expect([...out]).toEqual([1, 0.25, -0.75]);
    expect([...sampleCubeLut(lut, [8, -2, 9])]).toEqual([2, 0, -1]);
    const src = cubeLutTextureSource(lut);
    expect([...src.data.slice(4, 8)]).toEqual([255, 0, 0, 255]);
    expect(src.depth).toBe(2);
    expect(() => sampleCubeLut(lut, [0, 0, NaN])).toThrow(RangeError);
  });
  it("checks declared extent, sample count, scalar syntax and budgets", async () => {
    for (const text of [
      "",
      "1 0 0",
      "LUT_3D_SIZE 1",
      "LUT_3D_SIZE 128000",
      "LUT_3D_SIZE 2\n0 frog 1",
      "LUT_3D_SIZE 2\n" + rows + "\n0 0 0",
      "DOMAIN_MAX 0 1 1\nLUT_3D_SIZE 2\n" + rows,
      "LUT_3D_SIZE 2\nLUT_3D_SIZE 2",
    ])
      await expect(load(text)).rejects.toThrow();
    await expect(
      createCubeLutLoader({ maximumBytes: 2 }).load(
        new Response(rows),
        "large.cube",
      ),
    ).rejects.toThrow();
  });
});

describe("Autodesk 3DL color tables", () => {
  const parse = (s: string) =>
    create3dlLutLoader().load(new Response(s), "grade.3dl");
  it("reorders blue-fastest rows and scales unsigned codes to the inferred bit depth", async () => {
    const rows = Array.from({ length: 8 }, (_, i) =>
      [i >> 2, (i >> 1) & 1, i & 1].map((x) => x * 1023).join(" "),
    );
    const lut = await parse(
      ["# grade", "3DMESH", "Mesh 0 10", "0 1023", ...rows].join("\n"),
    );
    expect([...sampleCubeLut(lut, [1, 0, 0.5])]).toEqual([
      1023 / 1024,
      0,
      1023 / 2048,
    ]);
    expect([
      ...sampleCubeLut(await parse("0 1\n" + "0 0 0\n".repeat(8)), [1, 1, 1]),
    ]).toEqual([0, 0, 0]);
  });
  it("rejects inconsistent grids and incomplete or oversized tables", async () => {
    for (const s of [
      "0",
      "0 0",
      "0 1 3",
      "0 -1",
      "0 1\n0 0 0",
      "0 1\n" + "0 0 0\n".repeat(9),
    ])
      await expect(parse(s)).rejects.toThrow();
    await expect(
      create3dlLutLoader({ maximumDecodedBytes: 64 }).load(
        new Response("0 1"),
        "size.3dl",
      ),
    ).rejects.toThrow();
  });
});

it("validates LUT image shape, honors decode limits and flips rows within slices", async () => {
  const data = Uint8Array.from({ length: 32 }, (_, i) => i);
  for (const [width, height] of [
    [4, 2],
    [2, 4],
  ]) {
    for (const flipSliceRows of [true, false]) {
      const lut = await createImageLutLoader({
        decode: () => ({ width, height, data }),
        flipSliceRows,
      }).load(new Response(data), "grade.png");
      expect(lut.depth).toBe(2);
      expect(lut.data[0]).toBe(flipSliceRows ? width * 4 : 0);
    }
  }
  for (const [width, height] of [
    [1, 1],
    [3, 3],
  ]) {
    await expect(
      createImageLutLoader({
        decode: () => ({
          width,
          height,
          data: new Uint8Array(width * height * 4),
        }),
      }).load(new Response(data), "bad.png"),
    ).rejects.toThrow();
  }
  await expect(
    createImageLutLoader({
      decode: () => ({ width: 2, height: 4, data }),
      maximumDecodedBytes: 16,
    }).load(new Response(data), "large.png"),
  ).rejects.toThrow();
});
