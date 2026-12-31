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
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("matches packed RGB and CSS output in encoded and linear spaces", () => {
  const r187 = recording.inOrder("packed RGB and CSS output in encoded");

  const native = new ColorManagement();
  for (const space of ["srgb", "srgb-linear"] as const) {
    for (const hex of [0, 0x01020f, 0xffffff, 0xff6699, -0.2, 1.5]) {
      const rgb = unpackRgbHex(hex, undefined, space, native);
      r187<number[]>("ref").forEach((v, i) =>
        expect(rgb[i]).toBeCloseTo(v, 12),
      );
      expect(packRgbHex(rgb, space, native)).toBe(r187("getHex"));
      expect(formatRgbStyle(rgb, space, native)).toBe(r187("getStyle"));
    }
  }
  const hdr: ColorRGB = [-0.4, 1.5, 0.02];
  expect(packRgbHex(hdr)).toBe(0x00ff27);
  expect(formatRgbStyle(hdr)).toBe("rgb(-1318,305,39)");
  expect(unpackRgbHex(0xffffff)).toEqual([1, 1, 1]);
});

it("matches hue offsets and long-way HSL interpolation with either aliased output", () => {
  const r187 = recording.inOrder("hue offsets and long-way HSL interpolation");

  const first: ColorRGB = [1, 0, 0.2],
    second: ColorRGB = [1, 0.2, 0];
  for (const alpha of [-0.5, 0, 0.5, 1, 1.4]) {
    for (const end of [false, true]) {
      const a: ColorRGB = [...first],
        b: ColorRGB = [...second];
      const result = lerpRgbHSL(a, b, alpha, end ? b : a);
      r187<number[]>("ref").forEach((v, i) =>
        expect(result[i]).toBeCloseTo(v, 10),
      );
    }
    const copy: ColorRGB = [...first];
    const result = offsetRgbHSL(copy, alpha, 0.2, -0.15, copy);
    r187<number[]>("offsetHSL").forEach((v, i) =>
      expect(result[i]).toBeCloseTo(v, 10),
    );
  }
});

it("replays the r187 random stream, sampled ranges and version-four UUIDs", () => {
  const r187 = recording.inOrder("replays random stream, sampled ranges");

  for (const seed of [0, 1234567, -125, 4294967295]) {
    const source = createMulberry32(seed);
    expect(source.nextFloat01()).toBe(r187("seededRandom"));
    for (let i = 0; i < 500; i++)
      expect(source.nextFloat01()).toBe(r187("reference.seededRandom"));
  }
  const a = createMulberry32(),
    b = createMulberry32();
  const spy = vi
    .spyOn(Math, "random")
    .mockImplementation(() => a.nextFloat01());
  try {
    for (let i = 0; i < 20; i++) {
      expect(sampleUuid(b)).toBe(r187("generateUUID"));
      expect(-3 + Math.floor(b.nextFloat01() * 12)).toBe(r187("randInt"));
      expect(-3 + b.nextFloat01() * 11).toBe(r187("randFloat"));
      expect(3 * (0.5 - b.nextFloat01())).toBe(r187("randFloatSpread"));
    }
  } finally {
    spy.mockRestore();
  }
});

it("keeps a separately counted public callable ledger for each reference family", async () => {
  const r187 = recording.inOrder("keeps a separately counted public callable");

  const { readFile } = await import("node:fs/promises");
  const ledger = await readFile(
    new URL(
      "../../../docs/guides/three-color-scalar-functions.md",
      import.meta.url,
    ),
    "utf8",
  );
  for (const [family, count] of [
    ["Color", 36],
    ["ColorManagement", 8],
    ["MathUtils", 22],
  ] as const) {
    const members = r187("members");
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

function float64Order(value: number): bigint {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  const bits = view.getBigUint64(0);
  const magnitude = bits & BigInt("0x7fffffffffffffff");
  return bits >> BigInt(63) === BigInt(1) ? -magnitude : magnitude;
}

/** Different Math.pow (libm) implementations can differ by one Float64 ULP. */
function expectWithinOneUlp(
  actual: readonly number[],
  expected: unknown,
): void {
  expect(Array.isArray(expected)).toBe(true);
  const reference = expected as readonly number[];
  expect(actual).toHaveLength(reference.length);
  actual.forEach((value, index) => {
    const other = reference[index];
    expect(typeof other).toBe("number");
    expect(Number.isFinite(value)).toBe(true);
    expect(Number.isFinite(other)).toBe(true);
    if (value === 0 && other === 0) expect(value).toBe(other);
    const a = float64Order(value);
    const b = float64Order(other);
    const distance = a > b ? a - b : b - a;
    expect(
      distance <= BigInt(1),
      "component " +
        index +
        ": " +
        value +
        " differs from " +
        other +
        " by " +
        distance +
        " ULP",
    ).toBe(true);
  });
}

it("reproduces all named CSS inputs and signed reference transfer behavior", async () => {
  const r187 = recording.inOrder("all named CSS inputs and signed reference");

  const { parseColorRGB } = await import("../src/index.js");
  const manager = new ColorManagement();
  const names = Object.keys(r187("NAMES"));
  for (const name of names) {
    expectWithinOneUlp(
      manager.colorSpaceToWorking(parseColorRGB(name), "srgb"),
      r187("target"),
    );
  }
  for (const rgb of [
    [-0.3, 0.3, 1.4],
    [0.0031308, 0.04045, 1.2],
  ] satisfies ColorRGB[]) {
    const decoded = manager.convert([...rgb], "srgb", "srgb-linear");
    const encoded = manager.convert([...rgb], "srgb-linear", "srgb");
    expectWithinOneUlp(decoded, r187("copySRGBToLinear"));
    expectWithinOneUlp(decoded, r187("convertSRGBToLinear"));
    expectWithinOneUlp(encoded, r187("copyLinearToSRGB"));
    expectWithinOneUlp(encoded, r187("convertLinearToSRGB"));
  }
});
