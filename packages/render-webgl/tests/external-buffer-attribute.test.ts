import { expect, it } from "vitest";
import { planeGeometry } from "@fourjs/geometry";
import {
  bindWebglBufferAttribute,
  borrowedWebglField,
  type WebglBufferAttributeOptions,
  type WebglBufferAttributeContext,
} from "../src/external-buffer-attribute.js";
it("validates ownership and r187 descriptors and preserves caller bindings on errors and replacement", () => {
  const geometry = planeGeometry(),
    buffer = {},
    other = {},
    restore = {};
  let bound: object | null = restore,
    bytes = 16;
  const ctx = {
    ARRAY_BUFFER: 34962,
    ARRAY_BUFFER_BINDING: 34964,
    BUFFER_SIZE: 34660,
    isBuffer: (v: unknown) => v === buffer,
    getParameter: () => bound,
    bindBuffer: (_: number, v: object | null) => {
      bound = v;
    },
    getBufferParameter: () => bytes,
  } as unknown as WebglBufferAttributeContext;
  // The fields of `new GLBufferAttribute(buffer, 0x1401, 1, 1, count, true)`
  // in three r187
  const opts = {
    buffer,
    count: geometry.vertexCount,
    type: 0x1401,
    itemSize: 1,
    normalized: true,
  } as const;
  try {
    const a = bindWebglBufferAttribute(ctx, geometry, "shade", opts),
      b = bindWebglBufferAttribute(ctx, geometry, "shade", opts);
    a();
    expect(borrowedWebglField(geometry, ctx, "shade")).toMatchObject(opts);
    expect(borrowedWebglField(geometry, other, "shade")).toBeUndefined();
    expect(bound).toBe(restore);
    b();
    for (const name of ["__a", "a__b", "position", "!"])
      expect(() =>
        bindWebglBufferAttribute(ctx, geometry, name, opts),
      ).toThrow();
    for (const o of [
      { buffer: other },
      { type: 0 },
      { count: -1 },
      { count: 1.5 },
      { count: 0 },
      { itemSize: 0 },
      { itemSize: 5 },
      { itemSize: 1.5 },
      { rate: "bad" },
    ])
      expect(() =>
        bindWebglBufferAttribute(ctx, geometry, "shade", {
          ...opts,
          ...o,
        } as WebglBufferAttributeOptions),
      ).toThrow();
    expect(() =>
      bindWebglBufferAttribute(
        { ...ctx, bindBuffer: () => {} },
        geometry,
        "shade",
        opts,
      ),
    ).toThrow(/storage/);
    bytes = 1;
    expect(() =>
      bindWebglBufferAttribute(ctx, geometry, "shade", opts),
    ).toThrow();
    expect(bound).toBe(restore);
    geometry.dispose();
    expect(() =>
      bindWebglBufferAttribute(ctx, geometry, "shade", opts),
    ).toThrow();
  } finally {
    geometry.dispose();
  }
});
