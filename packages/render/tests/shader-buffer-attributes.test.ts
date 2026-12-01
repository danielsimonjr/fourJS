import { expect, it } from "vitest";
import {
  BufferAttribute,
  BufferGeometry,
  InterleavedStream,
  planeGeometry,
} from "@fourjs/geometry";
import { NodeMaterialBuilder, ShaderGraphBuilder } from "@fourjs/materials";
import {
  bindShaderBufferAttribute,
  resolveShaderVertexColor,
} from "../src/index.js";

it("resolves primary, indexed and missing colors without changing geometry's authored attributes", () => {
  const geometry = planeGeometry(),
    count = geometry.vertexCount;
  try {
    const white = resolveShaderVertexColor(geometry, "color1")!;
    expect([...white.array]).toEqual(Array(count * 4).fill(1));
    expect(resolveShaderVertexColor(geometry, "color0")).toBe(white);
    expect(geometry.getAttribute("color1")).toBeUndefined();
    geometry.colors = new Float32Array(count * 4).fill(0.75);
    const primary = resolveShaderVertexColor(geometry, "color0")!;
    expect(primary.array).toBe(geometry.colors);
    geometry.markDirty();
    expect(resolveShaderVertexColor(geometry, "color0")!.version).toBe(
      geometry.version,
    );
    for (const n of [1, 2, 3, 4] as const) {
      const source = new BufferAttribute(
        new Float32Array(count * n).fill(0.5),
        n,
      );
      geometry.setAttribute("color1", source);
      const color = resolveShaderVertexColor(geometry, "color1")!;
      expect([...color.array].slice(0, 4)).toEqual([
        0.5,
        0.5,
        n === 2 ? 0 : 0.5,
        n === 1 || n === 4 ? 0.5 : 1,
      ]);
      expect(resolveShaderVertexColor(geometry, "color1")).toBe(color);
      source.setComponent(0, 0, 0.25);
      expect(resolveShaderVertexColor(geometry, "color1")!.array[0]).toBe(0.25);
    }
    const instances = new BufferAttribute(
      new Float32Array([0]),
      1,
      false,
      "instance",
    );
    geometry.setAttribute("color1", instances);
    expect(resolveShaderVertexColor(geometry, "color1")).toBe(instances);
  } finally {
    geometry.dispose();
  }
});

it("binds packed fields, padded matrices and invalid layouts atomically", () => {
  const geometry = planeGeometry(),
    count = geometry.vertexCount,
    b = new NodeMaterialBuilder();
  try {
    const packed = new BufferAttribute(new Float32Array(count * 2), 2);
    expect(
      b.typeOf(bindShaderBufferAttribute(b, geometry, "packed", packed)),
    ).toBe("vec2");
    for (const width of [9, 16]) {
      const stream = new InterleavedStream(
        new Float32Array(count * width),
        width,
      );
      expect(
        b.typeOf(
          bindShaderBufferAttribute(b, geometry, "matrix" + width, stream),
        ),
      ).toBe("mat" + Math.sqrt(width));
    }
    const interleaved = new InterleavedStream(new Float32Array(count * 11), 11);
    expect(
      b.typeOf(
        bindShaderBufferAttribute(
          b,
          geometry,
          "matrix",
          interleaved,
          "mat3",
          2,
        ),
      ),
    ).toBe("mat3");
    interleaved.array[2] = 0.6;
    interleaved.markDirty();
    expect(geometry.getAttribute("matrix_c0")!.getX(0)).toBeCloseTo(0.6);
    for (const call of [
      () =>
        bindShaderBufferAttribute(
          new ShaderGraphBuilder("screen"),
          geometry,
          "a",
          packed,
        ),
      () => bindShaderBufferAttribute(b, geometry, "color", packed),
      () => bindShaderBufferAttribute(b, geometry, "data", packed, "vec2", -1),
      () => bindShaderBufferAttribute(b, geometry, "data", packed, "vec4"),
      () => bindShaderBufferAttribute(b, geometry, "data", interleaved, "mat4"),
      () =>
        bindShaderBufferAttribute(
          b,
          geometry,
          "a".repeat(63),
          interleaved,
          "mat3",
        ),
      () =>
        bindShaderBufferAttribute(
          b,
          geometry,
          "data",
          new BufferAttribute(new Float32Array([1]), 1),
        ),
    ])
      expect(call).toThrow(RangeError);
    expect(geometry.getAttribute("data")).toBeUndefined();
    const disposed = new BufferGeometry({ positions: new Float32Array(0) });
    disposed.dispose();
    expect(() =>
      bindShaderBufferAttribute(b, disposed, "data", packed),
    ).toThrow(RangeError);
  } finally {
    geometry.dispose();
  }
});
