import { it, expect } from "vitest";
import { encodeFloat16 } from "@fourjs/render";
import { parse3dlLut } from "@fourjs/assets";
import { LUTCubeLoader } from "../src/compat/addons/loaders/LUTCubeLoader.js";
import { LUT3dlLoader } from "../src/compat/addons/loaders/LUT3dlLoader.js";
import { LUTImageLoader } from "../src/compat/addons/loaders/LUTImageLoader.js";
import { IESLoader } from "../src/compat/addons/loaders/IESLoader.js";
import * as F from "../src/compat/three.js";
const uri = (text) =>
  "data:text/plain;base64," + Buffer.from(text).toString("base64");
const lamp =
  "IESNA:LM-63-2002\nTILT=NONE\n1 1000 2 3 1 1 2 0 0 0\n1 1 10\n0 90 180\n0\n100 50 0";
const table =
  'TITLE "Cool"\nDOMAIN_MIN -1 0 2\nDOMAIN_MAX 1 3 4\nLUT_3D_SIZE 2\n' +
  Array(8).fill("-0.5 0.5 2").join("\n");
it("keeps the CUBE title, ranges and overshoot in a floating volume", async () => {
  const source = new LUTCubeLoader();
  const packed = source.parse(table);
  expect(packed.title).toBe("Cool");
  expect(packed.domainMin.toArray()).toEqual([-1, 0, 2]);
  expect(packed.domainMax.toArray()).toEqual([1, 3, 4]);
  expect(Array.from(packed.texture3D.image.data.slice(0, 4))).toEqual([
    0, 128, 255, 255,
  ]);
  expect(packed.texture3D.native.format).toBe("rgba8unorm");
  const { size, texture3D: t } = await source
    .setType(F.FloatType)
    .loadAsync(uri(table));
  expect(size).toBe(2);
  expect(t.image.data.slice(0, 4)).toEqual(new Float32Array([-0.5, 0.5, 2, 1]));
  expect(t.native.format).toBe("rgba16float");
  expect(
    new Uint16Array(t.native.data.buffer, t.native.data.byteOffset, 4),
  ).toEqual(Uint16Array.from([-0.5, 0.5, 2, 1], encodeFloat16));
  expect(t.clone().native.depth).toBe(2);
  expect(t.source.toJSON().url).toMatchObject({
    depth: 2,
    type: "Float32Array",
  });
  expect(() => source.setType(-1)).toThrow();
  expect(() => source.parse("LUT_3D_SIZE 99999999")).toThrow();
  t.dispose();
  packed.texture3D.dispose();
});
it("transposes 3DL samples into a red-fastest volume", async () => {
  const text =
    "0 15\n" +
    Array.from({ length: 8 }, (_, i) => [i * 1.5, 7 - i, i % 3].join(" ")).join(
      "\n",
    );
  const { texture3D: t } = await new LUT3dlLoader()
    .setType(F.FloatType)
    .loadAsync(uri(text));
  const { rgb } = parse3dlLut(text);
  for (let j = 0; j < 8; j++)
    expect(t.image.data.slice(j * 4, j * 4 + 3)).toEqual(
      rgb.slice(j * 3, j * 3 + 3),
    );
  expect(t.native.dimension).toBe("3d");
  expect(() => new LUT3dlLoader().parse("0 15")).toThrow();
  t.dispose();
});
it("packs image strips by slice, accepts decoded image data and rejects invalid dimensions", () => {
  const data = Uint8ClampedArray.from({ length: 32 }, (_, i) => i);
  const source = new LUTImageLoader();
  const a = source.parse({ width: 4, height: 2, data });
  expect(a.size).toBe(2);
  expect(a.texture3D.image.data[8]).toBe(16);
  source.flip = true;
  const b = source.parse({ width: 2, height: 4, data });
  expect(b.texture3D.image.data[0]).toBe(8);
  expect(b.texture3D.image.data[16]).toBe(24);
  expect(() => source.parse({ width: 2, height: 2, data })).toThrow();
  expect(() => source.parse({ width: 2, height: 4, data: null })).toThrow();
  a.texture3D.dispose();
  b.texture3D.dispose();
});
it("validates linear floating layers and checks volume size before allocating", () => {
  const a = new F.Data3DTexture(new Uint16Array(32), 2, 2, 2);
  a.type = F.HalfFloatType;
  expect(a.native.format).toBe("rgba16float");
  a.type = F.FloatType;
  expect(() => a.validate()).toThrow();
  a.type = F.HalfFloatType;
  a.colorSpace = F.SRGBColorSpace;
  expect(() => a.validate()).toThrow();
  const huge = new F.Data3DTexture(null, 4096, 4096, 4096);
  huge.type = F.FloatType;
  expect(() => huge.validate()).toThrow();
  a.dispose();
});
it("normalizes IES polar profiles and preserves component types", async () => {
  const source = new IESLoader();
  const t = await source.loadAsync(uri(lamp));
  expect(t.image.data[0]).toBe(encodeFloat16(1));
  expect(t.image.data[179]).toBe(0);
  expect(t.native.format).toBe("rgba16float");
  const f = source.setDataType(F.FloatType).parse(lamp);
  expect(f.image.data[90]).toBeCloseTo(1 - 90 / 179);
  expect(f.image.data).toBeInstanceOf(Float32Array);
  const bytes = source.setDataType(F.UnsignedByteType).parse(lamp);
  expect(bytes.image.data[0]).toBe(255);
  expect(bytes.native.format).toBe("r8unorm");
  expect(() => source.setDataType(-1)).toThrow();
  await expect(source.loadAsync(uri("bad format"))).rejects.toThrow();
  t.dispose();
  f.dispose();
  bytes.dispose();
});

it("keeps concurrent requests at their original precision", async () => {
  const lut = new LUTCubeLoader(),
    ies = new IESLoader();
  const [a, b, c, d] = await Promise.all([
    lut.setType(F.FloatType).loadAsync(uri(table)),
    lut.setType(F.UnsignedByteType).loadAsync(uri(table)),
    ies.setDataType(F.FloatType).loadAsync(uri(lamp)),
    ies.setDataType(F.UnsignedByteType).loadAsync(uri(lamp)),
  ]);
  expect(a.texture3D.image.data[2]).toBe(2);
  expect(b.texture3D.image.data[2]).toBe(255);
  expect(c.image.data[0]).toBe(1);
  expect(d.image.data[0]).toBe(255);
  for (const t of [a.texture3D, b.texture3D, c, d]) t.dispose();
});
