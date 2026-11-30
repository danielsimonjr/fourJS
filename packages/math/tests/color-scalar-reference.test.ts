import { Color, MathUtils as reference } from "three";
import { expect, it, vi } from "vitest";
import {
  createMulberry32,
  sampleUuid,
  unpackRgbHex,
  packRgbHex,
  formatRgbStyle,
  offsetRgbHSL,
  lerpRgbHSL,
  ColorManagement,
  type ColorRGB,
} from "../src/index.js";

it("matches packed RGB and CSS output in encoded and linear spaces", () => {
  const native = new ColorManagement();
  for (const space of ["srgb", "srgb-linear"] as const) {
    for (const hex of [0, 0x01020f, 0xffffff, 0xff6699, -0.2, 1.5]) {
      const ref = new Color().setHex(hex, space);
      const rgb = unpackRgbHex(hex, undefined, space, native);
      ref.toArray().forEach((v, i) => expect(rgb[i]).toBeCloseTo(v, 12));
      expect(packRgbHex(rgb, space, native)).toBe(ref.getHex(space));
      expect(formatRgbStyle(rgb, space, native)).toBe(ref.getStyle(space));
    }
  }
  const hdr: ColorRGB = [-0.4, 1.5, 0.02];
  const ref = new Color(...hdr);
  expect(packRgbHex(hdr)).toBe(ref.getHex());
  expect(formatRgbStyle(hdr)).toBe(ref.getStyle());
  expect(unpackRgbHex(0xffffff)).toEqual([1, 1, 1]);
});

it("matches hue offsets and long-way HSL interpolation with either aliased output", () => {
  const first: ColorRGB = [1, 0, 0.2],
    second: ColorRGB = [1, 0.2, 0];
  for (const alpha of [-0.5, 0, 0.5, 1, 1.4]) {
    const ref = new Color(...first).lerpHSL(new Color(...second), alpha);
    for (const end of [false, true]) {
      const a: ColorRGB = [...first],
        b: ColorRGB = [...second];
      const result = lerpRgbHSL(a, b, alpha, end ? b : a);
      ref.toArray().forEach((v, i) => expect(result[i]).toBeCloseTo(v, 10));
    }
    const copy: ColorRGB = [...first];
    const result = offsetRgbHSL(copy, alpha, 0.2, -0.15, copy);
    new Color(...first)
      .offsetHSL(alpha, 0.2, -0.15)
      .toArray()
      .forEach((v, i) => expect(result[i]).toBeCloseTo(v, 10));
  }
});

it("replays the r187 random stream, sampled ranges and version-four UUIDs", () => {
  for (const seed of [0, 1234567, -125, 4294967295]) {
    const source = createMulberry32(seed);
    expect(source.nextFloat01()).toBe(reference.seededRandom(seed));
    for (let i = 0; i < 500; i++)
      expect(source.nextFloat01()).toBe(reference.seededRandom());
  }
  const a = createMulberry32(),
    b = createMulberry32();
  const spy = vi
    .spyOn(Math, "random")
    .mockImplementation(() => a.nextFloat01());
  try {
    for (let i = 0; i < 20; i++) {
      expect(sampleUuid(b)).toBe(reference.generateUUID());
      expect(-3 + Math.floor(b.nextFloat01() * 12)).toBe(
        reference.randInt(-3, 8),
      );
      expect(-3 + b.nextFloat01() * 11).toBe(reference.randFloat(-3, 8));
      expect(3 * (0.5 - b.nextFloat01())).toBe(reference.randFloatSpread(3));
    }
  } finally {
    spy.mockRestore();
  }
});

it("keeps a separately counted public callable ledger for each reference family", async () => {
  const { readFile } = await import("node:fs/promises");
  const { ColorManagement: referenceManagement } = await import("three");
  const ledger = await readFile(
    new URL(
      "../../../docs/guides/three-color-scalar-functions.md",
      import.meta.url,
    ),
    "utf8",
  );
  for (const [family, owner, count] of [
    ["Color", Color.prototype, 36],
    ["ColorManagement", referenceManagement, 8],
    ["MathUtils", reference, 22],
  ] as const) {
    const members = Reflect.ownKeys(owner)
      .filter(
        (k) =>
          k !== "constructor" &&
          !String(k).startsWith("_") &&
          typeof Reflect.get(owner, k) === "function",
      )
      .map((k) => (k === Symbol.iterator ? "Symbol.iterator" : String(k)));
    const section = ledger
      .split(`## ${family} (${count})`)[1]
      .split("\n## ")[0];
    const documented = section
      .split("\n")
      .filter((line) => line.startsWith("|"))
      .slice(2)
      .flatMap((line) => line.split("|")[1].trim().split(", "));
    expect(members).toHaveLength(count);
    expect(documented.sort()).toEqual(members.sort());
  }
});

it("reproduces all named CSS inputs and signed reference transfer behavior", async () => {
  const { parseColorRGB } = await import("../src/index.js");
  const manager = new ColorManagement();
  for (const name of Object.keys(Color.NAMES)) {
    const target = new Color().setColorName(name);
    expect(manager.colorSpaceToWorking(parseColorRGB(name), "srgb")).toEqual(
      target.toArray(),
    );
    expect(new Color().setStyle(name).toArray()).toEqual(target.toArray());
  }
  for (const rgb of [
    [-0.3, 0.3, 1.4],
    [0.0031308, 0.04045, 1.2],
  ] satisfies ColorRGB[]) {
    const color = new Color(...rgb);
    const decoded = manager.convert([...rgb], "srgb", "srgb-linear");
    const encoded = manager.convert([...rgb], "srgb-linear", "srgb");
    expect(decoded).toEqual(new Color().copySRGBToLinear(color).toArray());
    expect(decoded).toEqual(color.clone().convertSRGBToLinear().toArray());
    expect(encoded).toEqual(new Color().copyLinearToSRGB(color).toArray());
    expect(encoded).toEqual(color.clone().convertLinearToSRGB().toArray());
  }
});
