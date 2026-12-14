import { Rectangle2 } from "@fourjs/math";
import { describe, expect, it } from "vitest";
import {
  CanvasTexture,
  DecodedImageSource,
  type DecodedImagePixels,
} from "../src/index.js";

describe("DecodedImageSource", () => {
  it("copies clamped subviews and flips top-first rows once at the texture boundary", () => {
    const data = new Uint8ClampedArray([
      42, 1, 2, 3, 4, 5, 6, 7, 8, 42,
    ]).subarray(1, 9);
    const image = new DecodedImageSource(
      { width: 1, height: 2, data },
      { maximumBytes: 8 },
    );
    data.fill(99);
    const texture = new CanvasTexture(image);
    texture.update();
    expect(texture.colorSpace).toBe("srgb");
    expect(texture.data).toEqual(new Uint8Array([5, 6, 7, 8, 1, 2, 3, 4]));
    texture.dispose();
  });

  it("borrows by request and detects a detached array", () => {
    const data = new Uint8Array(8);
    const image = new DecodedImageSource(
      {
        width: 1,
        height: 2,
        data,
        origin: "bottom-left",
        colorSpace: "linear",
      },
      { copy: false },
    );
    const texture = new CanvasTexture(image);
    texture.update();
    data[0] = 255;
    texture.invalidate();
    texture.update();
    expect(texture.data).toEqual(data);
    expect(texture.colorSpace).toBe("linear");
    structuredClone(data, { transfer: [data.buffer] });
    expect(() => image.readPixels(new Uint8Array(8))).toThrowError(
      expect.objectContaining({ code: "INVALID_APPLICATION_STATE" }),
    );
    texture.dispose();
  });

  it.each(["top-left", "bottom-left"] as const)(
    "maps %s invalidations to texture rows",
    (origin) => {
      const data = new Uint8Array(16);
      const texture = new CanvasTexture(
        new DecodedImageSource(
          { width: 1, height: 4, data, origin },
          { copy: false },
        ),
      );
      texture.update();
      const before = texture.version;
      data[0] = 200;
      const rect = new Rectangle2(0, 0, 1, 1);
      texture.invalidate(rect);
      texture.update();
      const y = origin === "top-left" ? 3 : 0;
      expect(texture.getDirtyRegion(before)).toEqual(
        new Rectangle2(0, y, 1, 1),
      );
      expect(texture.data?.[4 * y]).toBe(200);
      expect(rect.y).toBe(0);
      texture.dispose();
    },
  );
  const pixel = { width: 1, height: 1, data: new Uint8Array(4) };
  it("checks shape, representation and limit before copying", () => {
    for (const image of [
      { width: 0 },
      { height: -1 },
      { height: 1.5 },
      { width: Number.MAX_SAFE_INTEGER },
      { data: new Float32Array(1) },
      { data: new Uint8Array(5) },
      { data: new Uint8Array(3) },
      {},
    ]) {
      expect(
        () =>
          new DecodedImageSource({ ...pixel, ...image } as DecodedImagePixels, {
            maximumBytes: Object.keys(image).length ? Infinity : 3,
          }),
      ).toThrowError(
        expect.objectContaining({ code: "UNTRUSTED_INPUT_REJECTED" }),
      );
    }
  });
  it("refuses invalid configuration", () => {
    for (const maximumBytes of [0, -1, NaN])
      expect(() => new DecodedImageSource(pixel, { maximumBytes })).toThrow(
        RangeError,
      );
    expect(
      () => new DecodedImageSource(pixel, { copy: 0 as unknown as boolean }),
    ).toThrow(RangeError);
    for (const overrides of [{ origin: "middle" }, { colorSpace: "unknown" }])
      expect(
        () =>
          new DecodedImageSource({
            ...pixel,
            ...overrides,
          } as DecodedImagePixels),
      ).toThrow(RangeError);
  });
});
