import { expect, it } from "vitest";
import {
  createKtx1TextureLoader,
  type Ktx1TextureOptions,
} from "../src/ktx1.js";
const signature = [171, 75, 84, 88, 32, 49, 49, 187, 13, 10, 26, 10];
function file(
  internal: number,
  sizes: number[],
  faces = 1,
  big = false,
  orientation = "",
) {
  const meta = orientation
    ? new TextEncoder().encode("KTXOrientation\0" + orientation + "\0")
    : new Uint8Array();
  const extra = meta.length ? 4 + 4 * Math.ceil(meta.length / 4) : 0;
  const bytes = new Uint8Array(
    64 + extra + sizes.reduce((a, n) => a + 4 + n * faces, 0),
  );
  const v = new DataView(bytes.buffer);
  const put = (i: number, n: number) => v.setUint32(i, n, !big);
  bytes.set(signature);
  put(12, 0x04030201);
  put(20, 1);
  put(28, internal);
  put(32, 0x1908);
  put(36, 2);
  put(40, 2);
  put(52, faces);
  put(56, sizes.length);
  put(60, extra);
  if (extra) {
    put(64, meta.length);
    bytes.set(meta, 68);
  }
  let pos = 64 + extra;
  const starts = sizes.map((n) => {
    put(pos, n);
    pos += 4;
    const start = pos;
    pos += n * faces;
    return start;
  });
  return { bytes, put, starts };
}
const load = (data: Uint8Array<ArrayBuffer>, opts: Ktx1TextureOptions = {}) =>
  createKtx1TextureLoader({ flipY: false, ...opts }).load(
    new Response(data),
    "sample.ktx",
  );
it("normalizes explicit S and T orientation and reads padded big-endian RGB rows", async () => {
  const { bytes, put, starts } = file(0x8051, [16], 1, true, "S=l,T=u");
  put(16, 0x1401);
  put(24, 0x1907);
  put(32, 0x1907);
  bytes.set([1, 2, 3, 4, 5, 6, 0, 0, 7, 8, 9, 10, 11, 12, 0, 0], starts[0]);
  expect([...(await load(bytes)).data]).toEqual([
    10, 11, 12, 255, 7, 8, 9, 255, 4, 5, 6, 255, 1, 2, 3, 255,
  ]);
});
it("distinguishes BC1 RGB opaque black from BC1 RGBA transparency on selected cube mips", async () => {
  const { bytes, put, starts } = file(0x83f0, [8, 8], 6);
  bytes.fill(255, starts[1] + 5 * 8 + 4, starts[1] + 6 * 8);
  expect([...(await load(bytes, { face: 5, level: 1 })).data]).toEqual([
    0, 0, 0, 255,
  ]);
  put(28, 0x83f1);
  expect([...(await load(bytes, { face: 5, level: 1 })).data]).toEqual([
    0, 0, 0, 0,
  ]);
  await expect(load(bytes.slice(0, -1))).rejects.toThrow();
});
it("rejects unsupported storage, malformed orientation, out-of-range surfaces and oversized output", async () => {
  const { bytes, put } = file(0x83f2, [16]);
  await expect(load(bytes, { level: 1 })).rejects.toThrow();
  await expect(load(bytes, { maximumDecodedBytes: 2 })).rejects.toThrow();
  await expect(load(bytes, { face: 6 })).rejects.toThrow();
  put(28, 0);
  await expect(load(bytes)).rejects.toThrow();
  put(12, 0);
  await expect(load(bytes)).rejects.toThrow();
  await expect(
    load(file(0x83f3, [16], 1, false, "bad").bytes),
  ).rejects.toThrow();
  expect(() => createKtx1TextureLoader({ level: -1 })).toThrow();
});
it("reads ETC1 individual and differential colors and rejects invalid differential endpoints", async () => {
  const { bytes, put, starts } = file(0x8d64, [8]);
  put(36, 4);
  put(40, 4);
  const start = starts[0];
  bytes.set([0x47, 0x58, 0x69, 0, 0, 0, 0, 0], start);
  const flat = await load(bytes);
  expect([...flat.data.slice(0, 4)]).toEqual([70, 87, 104, 255]);
  expect([...flat.data.slice(12, 16)]).toEqual([121, 138, 155, 255]);
  bytes.set([0x51, 0x57, 0x50, 3, 0, 0, 0, 0], start);
  const split = await load(bytes);
  expect([...split.data.slice(0, 4)]).toEqual([84, 84, 84, 255]);
  expect([...split.data.slice(32, 36)]).toEqual([92, 76, 84, 255]);
  bytes[start] = 4;
  await expect(load(bytes)).rejects.toThrow();
});

it("skips unknown metadata keys and rejects malformed metadata or a missing mip header", async () => {
  const fixture = () => file(0x83f1, [8], 1, false, "S=r,T=d");
  const custom = fixture();
  custom.bytes.set(new TextEncoder().encode("VendorMetadata"), 68);
  expect((await load(custom.bytes)).data.length).toBe(16);
  const truncated = fixture();
  truncated.put(60, 256);
  await expect(load(truncated.bytes)).rejects.toThrow(/metadata length/);
  const misaligned = fixture();
  misaligned.put(60, 5);
  await expect(load(misaligned.bytes)).rejects.toThrow(/metadata length/);
  for (const length of [0, 255]) {
    const entry = fixture();
    entry.put(64, length);
    await expect(load(entry.bytes)).rejects.toThrow(/key\/value/);
  }
  const key = fixture();
  key.bytes[68] = 0;
  await expect(load(key.bytes)).rejects.toThrow(/metadata key/);
  await expect(
    load(file(0x83f1, [8], 1, false, "S=r,T=d".repeat(16)).bytes),
  ).rejects.toThrow(/orientation/);
  await expect(load(file(0x83f1, [8]).bytes.slice(0, 64))).rejects.toThrow(
    /mip header/,
  );
});

it("retains native r187 KTX format identifiers, block payloads and mip dimensions", async () => {
  const { createKtx1BlockLoader } = await import("../src/ktx1.js");
  const { textureBlockLayouts } = await import("@fourjs/core");
  const { Texture } = await import("@fourjs/render");
  const { KTXLoader } = await import("three/addons/loaders/KTXLoader.js");
  const native = createKtx1BlockLoader();
  for (const [name, layout] of Object.entries(textureBlockLayouts)) {
    const [, blockBytes, bw, gl, glSrgb, , , bh = bw] = layout;
    for (const internal of [gl, glSrgb].filter(Boolean)) {
      const { bytes, put, starts } = file(
        internal,
        [4 * blockBytes, blockBytes, blockBytes],
        1,
        true,
        "S=l,T=u",
      );
      put(36, 2 * bw);
      put(40, 2 * bh);
      bytes[68 + 3] = "o".charCodeAt(0);
      starts.forEach((start, m) =>
        bytes.fill(m + 170, start, start + (m ? 1 : 4) * blockBytes),
      );
      const ref = new KTXLoader().parse(bytes.buffer, true);
      const result = native.parse(bytes.buffer);
      expect(ref.format).toBe(internal);
      expect([
        result.width,
        result.height,
        result.format,
        result.colorSpace,
      ]).toEqual([
        ref.width,
        ref.height,
        name,
        internal === glSrgb ? "srgb" : "linear",
      ]);
      expect(result.levels).toEqual(ref.mipmaps.map((m) => m.data));
      expect(result.uvTransform).toEqual({ repeat: [-1, 1], offset: [1, 0] });
      const texture = new Texture(result);
      expect(texture.format).toBe(name);
      texture.dispose();
    }
  }
});
it("preserves KTX cube face order, can select one face and validates excluded mips", async () => {
  const { createKtx1BlockLoader } = await import("../src/ktx1.js");
  const { bytes, put, starts } = file(0x8d64, [8, 8], 6);
  put(36, 4);
  put(40, 4);
  for (const [mip, start] of starts.entries())
    for (let f = 0; f < 6; f++)
      bytes.fill(16 * mip + f, start + f * 8, start + (f + 1) * 8);
  const full = await createKtx1BlockLoader().load(
    new Response(bytes),
    "example.ktx",
  );
  expect(full.dimension).toBe("cube");
  expect(full.format).toBe("etc2-rgb8unorm");
  expect(full.levels).toEqual(
    starts.map((start) => bytes.subarray(start, start + 48)),
  );
  const single = createKtx1BlockLoader({ face: 4, mipmaps: false });
  expect(single.parse(bytes.buffer).levels).toEqual([
    new Uint8Array(8).fill(4),
  ]);
  expect(() => single.parse(bytes.slice(0, -1).buffer)).toThrow();
  expect(() =>
    createKtx1BlockLoader({ supportedFormats: [] }).parse(bytes.buffer),
  ).toThrow();
  put(36, 2);
  put(40, 2);
  expect(() => single.parse(bytes.buffer)).toThrow();
});
