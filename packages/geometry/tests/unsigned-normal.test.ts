import { BufferAttribute, BufferGeometry } from "three";
import {
  compressNormals,
  compressUvs,
  compressPositions,
} from "three/addons/utils/GeometryCompressionUtils.js";
import { expect, it } from "vitest";
import {
  packUnsignedNormals,
  unpackUnsignedNormals,
  quantizeUvs,
  quantizeAttribute,
  dequantizeAttribute,
  type UnsignedNormalEncoding,
} from "../src/index.js";

it("matches reference normal bytes and limits round-trip angular error across both hemispheres", () => {
  const source = new Float32Array(1024 * 3);
  for (let i = 0; i < 1024; i++) {
    const z = 1 - (2 * i) / 1023,
      phi = i * 2.399963229728653,
      r = Math.sqrt(1 - z * z);
    source.set([Math.cos(phi) * r, Math.sin(phi) * r, z], i * 3);
  }
  for (const mode of ["angles", "cartesian"] as const) {
    const g = new BufferGeometry().setAttribute(
      "normal",
      new BufferAttribute(source, 3),
    );
    compressNormals(g, mode === "angles" ? "ANGLES" : "DEFAULT");
    const packed = packUnsignedNormals(source, mode);
    expect(packed).toEqual(g.getAttribute("normal").array);
    const decoded = unpackUnsignedNormals(packed);
    for (let i = 0; i < source.length; i += 3) {
      const dot =
        source[i] * decoded[i] +
        source[i + 1] * decoded[i + 1] +
        source[i + 2] * decoded[i + 2];
      expect(dot).toBeGreaterThan(Math.cos(0.008));
    }
  }
});

it("matches reference fixed-range UVs and bounds affine quantization error for tiled UVs and positions", () => {
  for (const [width, source] of [
    [2, new Float32Array([-1, 0, -0.25, 1, 0.42, -0.78])],
    [2, new Float32Array([-4, -3, 1.21, -3, 9, -3])],
    [3, new Float32Array([-3, -4, -9, 3, -4, 9, 0.21, -4, 1])],
  ] as const) {
    const name = width === 2 ? "uv" : "position";
    const g = new BufferGeometry().setAttribute(
      name,
      new BufferAttribute(source, width),
    );
    if (width === 2) compressUvs(g);
    else compressPositions(g);
    const oracle = g.getAttribute(name).array;
    const packed =
      width === 2 ? quantizeUvs(source) : quantizeAttribute(source, width);
    const decoded = dequantizeAttribute(packed);
    for (let i = 0; i < source.length; i++) {
      expect(Math.abs(packed.values[i] - oracle[i])).toBeLessThanOrEqual(
        source[0] === -1 ? 0 : 1,
      );
      expect(Math.abs(decoded[i] - source[i])).toBeLessThanOrEqual(
        packed.scale[i % width] / 2 + 1e-6,
      );
    }
  }
});

it("handles empty streams and rejects malformed encodings and coordinates", () => {
  expect(quantizeUvs(new Float32Array()).values).toHaveLength(0);
  expect(() => quantizeUvs(new Float32Array(1))).toThrow(RangeError);
  expect(() => quantizeUvs(new Float32Array([NaN, 0]))).toThrow(RangeError);
  expect(() => packUnsignedNormals(new Float32Array(1), "angles")).toThrow(
    RangeError,
  );
  expect(() =>
    packUnsignedNormals(new Float32Array(3), "other" as UnsignedNormalEncoding),
  ).toThrow(RangeError);
  expect(() => packUnsignedNormals(new Float32Array(3), "cartesian")).toThrow(
    RangeError,
  );
  expect(() => unpackUnsignedNormals(new Uint16Array(3))).toThrow(RangeError);
  expect(() => unpackUnsignedNormals(new Uint8Array(2))).toThrow(RangeError);
});
