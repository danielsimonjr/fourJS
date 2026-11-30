import { afterEach, expect, it, vi } from "vitest";
import { imageDataUrl } from "../src/index.js";
afterEach(() => vi.unstubAllGlobals());
it("retains existing data URIs and external sources in headless hosts", () => {
  const source = { width: 1, height: 1, src: "DATA:image/png;base64,AQID" };
  expect(imageDataUrl(source, "image/jpeg")).toBe(source.src);
  expect(imageDataUrl({ ...source, src: "art.png" })).toBe("art.png");
  expect(() => imageDataUrl({ width: 1, height: 1 })).toThrow(/canvas host/);
  expect(
    imageDataUrl({ ...source, src: "", toDataURL: (type) => String(type) }),
  ).toBe("image/png");
});
it("encodes top-down pixel buffers and drawable images with the host canvas", () => {
  const pixels = { data: new Uint8ClampedArray(4) },
    drawImage = vi.fn(),
    putImageData = vi.fn();
  const surface = {
    width: 0,
    height: 0,
    toDataURL: (type: string) => type,
    getContext: () => ({
      createImageData: () => pixels,
      putImageData,
      drawImage,
    }),
  };
  vi.stubGlobal("document", { createElement: () => surface });
  const raw = {
    width: 1,
    height: 1,
    data: new Uint8ClampedArray([7, 9, 123, 40]),
  };
  expect(imageDataUrl(raw)).toBe("image/png");
  expect(putImageData).toHaveBeenCalledWith(pixels, 0, 0);
  expect(pixels.data).toEqual(raw.data);
  const image = { width: 2, height: 3 };
  expect(imageDataUrl(image, "image/jpeg")).toBe("image/jpeg");
  expect(drawImage).toHaveBeenCalledWith(image, 0, 0, 2, 3);
  expect(() => imageDataUrl({ ...raw, width: 2 })).toThrow(RangeError);
  vi.stubGlobal("document", {
    createElement: () => ({ ...surface, getContext: () => null }),
  });
  expect(() => imageDataUrl(image)).toThrow(/context/);
});
