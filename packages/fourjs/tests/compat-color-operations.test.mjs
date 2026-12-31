import { expect, it, vi } from "vitest";
import { CSS_COLOR_NAMES } from "@fourjs/math";
import * as T from "../src/compat/three.js";
import * as WebGPU from "../src/compat/webgpu.js";
import { MaterialColor } from "../src/compat/basic.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const scalar = recorded(
  new URL("../../math/tests/color-scalar-reference.test.ts", import.meta.url),
);
const tuples = recorded(
  new URL("../../math/tests/color-tuple-recipes.test.mjs", import.meta.url),
);
const { Color } = T;

function compare(actual, expected) {
  expect(actual).toHaveLength(3);
  expected.forEach((value, index) =>
    expect(actual[index]).toBeCloseTo(value, 10),
  );
}

it("exports all 36 recorded Color operations through both compatibility paths", () => {
  const recordedNames = scalar.inOrder(
    "keeps a separately counted public callable",
  )("members");
  expect(WebGPU.Color).toBe(Color);
  expect(recordedNames).toHaveLength(36);
  for (const name of recordedNames) {
    const key = name === "Symbol.iterator" ? Symbol.iterator : name;
    expect(typeof Color.prototype[key], name).toBe("function");
  }
});

// Recorded sRGB values come from Math.pow and differ by a few ULP across libm implementations.
function expectRelativeClose(actual, expected, label) {
  expect(actual).toHaveLength(expected.length);
  for (let i = 0; i < expected.length; i++) {
    const a = actual[i];
    const b = expected[i];
    expect(
      Math.abs(a - b) <= 1e-14 * Math.max(1, Math.abs(b)),
      label ?? "channel " + i + ": " + a + " vs " + b,
    ).toBe(true);
  }
}

it("shares a frozen CSS lookup and decodes each recorded sRGB color by name", () => {
  const read = scalar.inOrder("all named CSS inputs and signed reference");
  const names = read("NAMES");
  expect(Color.NAMES).toBe(CSS_COLOR_NAMES);
  expect(Color.NAMES).toEqual(names);
  expect(Object.isFrozen(Color.NAMES)).toBe(true);
  expect(Reflect.set(Color.NAMES, "blue", 0)).toBe(false);
  expect(Reflect.set(Color, "NAMES", {})).toBe(false);
  const color = new Color();
  for (const name of Object.keys(names)) {
    expect(color.setColorName(name.toUpperCase())).toBe(color);
    expectRelativeClose([...color], read("target"), name);
  }
  expect(color.setColorName("gray", T.LinearSRGBColorSpace).r).toBe(128 / 255);
});

it("leaves working components unchanged for unsupported names and reports them to the active console", () => {
  const previous = T.getConsoleFunction();
  const report = vi.fn();
  T.setConsoleFunction(report);
  try {
    const color = new Color(0x123456);
    for (const name of ["__proto__", "constructor", "transparent", "#abcdef"]) {
      expect(color.setColorName(name)).toBe(color);
      expect(color.getHex()).toBe(0x123456);
      expect(report).toHaveBeenLastCalledWith(
        "warn",
        expect.stringContaining("Color"),
        name,
      );
    }
  } finally {
    T.setConsoleFunction(previous);
  }
});

it("replays signed, HDR and aliased RGB operations and column-major transforms", () => {
  const read = tuples.inOrder("reference tuple arithmetic, matrix");
  const a = new Color(-0.5, 0.6, 1.4),
    b = new Color(0.2, 1.5, -0.1);
  compare([...a.clone().add(b)], read("add"));
  const out = b.clone();
  expect(out.addColors(a, out)).toBe(out);
  compare([...out], read("addColors"));
  compare([...a.clone().addScalar(-0.4)], read("addScalar"));
  compare([...a.clone().sub(b)], [0, 0, 1.5]);
  compare([...a.clone().multiply(b)], read("multiply"));
  compare([...a.clone().multiplyScalar(-0.2)], read("multiplyScalar"));
  compare([...a.clone().lerp(b, 1.2)], read("lerp"));
  out.copy(b);
  compare([...out.lerpColors(a, out, 0.2)], read("lerpColors"));
  const mat = new T.Matrix3().set(2, 3, 5, -7, 11, 13, 17, 19, 23);
  compare([...a.clone().applyMatrix3(mat)], read("applyMatrix3"));
  expect(out.fromArray([0, ...a, 9], 1).toArray([], 2)).toEqual(
    read("fromArray"),
  );
  expect([...a]).toEqual([-0.5, 0.6, 1.4]);
  expect([...b]).toEqual([0.2, 1.5, -0.1]);
});

it("round-trips HSL in the selected input space, wrapping angles and clamping saturation and lightness", () => {
  const read = tuples.inOrder("tuple construction, managed RGB/HSL");
  const color = new Color().setHSL(0.43, 0.8, 0.6, T.SRGBColorSpace);
  const rgb = read("setHSL");
  compare([...color], rgb);
  const target = { h: 0, s: 0, l: 0 };
  expect(color.getHSL(target, T.SRGBColorSpace)).toBe(target);
  compare([target.h, target.s, target.l], read("pose"));
  compare([...color], rgb);
  compare([...color.setHSL(-0.5, 2, 0.5)], [0, 1, 1]);
  expect(color.getHSL(target)).toEqual({ h: 0.5, s: 1, l: 0.5 });
  compare([...color.setHSL(2, -1, 1.2)], [1, 1, 1]);
  expect(color.getHSL(target)).toEqual({ h: 0, s: 0, l: 1 });
  const enabled = T.ColorManagement.enabled;
  try {
    T.ColorManagement.enabled = false;
    compare([...color.setHSL(0.5, 0, 0.6, T.SRGBColorSpace)], [0.6, 0.6, 0.6]);
    expect(color.getHSL(target, T.SRGBColorSpace)).toEqual({
      h: 0,
      s: 0,
      l: 0.6,
    });
  } finally {
    T.ColorManagement.enabled = enabled;
  }
});

it("matches recorded numeric hue interpolation, extrapolation and offsets in working space", () => {
  const read = scalar.inOrder("hue offsets and long-way HSL interpolation");
  const first = new Color().set(1, 0, 0.2),
    second = new Color(1, 0.2, 0);
  for (const alpha of [-0.5, 0, 0.5, 1, 1.4]) {
    const color = first.clone();
    expect(color.lerpHSL(second, alpha)).toBe(color);
    compare([...color], read("ref"));
    compare([...second.clone().lerpHSL(first, 1 - alpha)], read("ref"));
    compare([...first.clone().offsetHSL(alpha, 0.2, -0.15)], read("offsetHSL"));
  }
  expect([...second]).toEqual([1, 0.2, 0]);
});

it("reads normalized attributes and writes working RGB into typed arrays at caller offsets", () => {
  const packed = new T.Uint8BufferAttribute(
    [0, 0, 0, 0, 51, 102, 204, 127],
    4,
    true,
  );
  const interleaved = new T.InterleavedBufferAttribute(
    new T.InterleavedBuffer(Uint8Array.of(255, 0, 0, 0, 255, 51, 102, 204), 4),
    3,
    1,
    true,
  );
  const color = new Color();
  for (const attribute of [packed, interleaved]) {
    expect(color.fromBufferAttribute(attribute, 1)).toBe(color);
    compare([...color], [0.2, 0.4, 0.8]);
  }
  const dst = new Float32Array(5);
  expect(
    color.setFromVector3(new T.Vector3(0.25, 2, -0.75)).toArray(dst, 1),
  ).toBe(dst);
  expect([...dst]).toEqual([0, 0.25, 2, -0.75, 0]);
  expect(color.setScalar(-0.5).toArray()).toEqual([-0.5, -0.5, -0.5]);
  expect(color.fromArray(dst, 1).toArray()).toEqual([0.25, 2, -0.75]);
  expect(() => color.toArray(color.native, 1)).toThrow(/read-only/);
  expect([...color]).toEqual([0.25, 2, -0.75]);
  expect(() => color.fromArray([1, 2])).toThrow(/finite/);
  expect(() => color.multiplyScalar(Infinity)).toThrow(/finite/);
  expect(() => color.fromBufferAttribute(packed, 2)).toThrow();
  expect([...color]).toEqual([0.25, 2, -0.75]);
});

it("publishes each complete edit once and keeps native material and light state live", () => {
  const update = vi.fn();
  const color = new MaterialColor(update);
  color
    .setScalar(0.5)
    .multiplyScalar(2)
    .sub(new Color(0.25, 0.5, 0.75));
  expect(update.mock.calls).toEqual([
    [0.5, 0.5, 0.5],
    [1, 1, 1],
    [0.75, 0.5, 0.25],
  ]);
  const light = new T.DirectionalLight();
  const material = new T.MeshStandardMaterial();
  try {
    for (const [linked, storage] of [
      [light.color, light.native.color],
      [material.color, material.native.baseColor],
    ]) {
      linked.fromArray([0.25, 0.5, 0.75]).lerp(new Color(0.75, 0.5, 0.25), 0.5);
      expect(Array.from(storage).slice(0, 3)).toEqual([0.5, 0.5, 0.5]);
      linked
        .setHSL(0, 1, 0.5)
        .applyMatrix3(new T.Matrix3().set(0, 1, 0, 0, 0, 1, 1, 0, 0));
      expect(Array.from(storage).slice(0, 3)).toEqual([0, 0, 1]);
    }
  } finally {
    light.dispose();
    material.dispose();
  }
});
