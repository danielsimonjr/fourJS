import { createFullscreenViewport, OrthographicCamera } from "@fourjs/scene";
import { describe, expect, it } from "vitest";
import {
  requirePickPass,
  resolvePickViewport,
  resolveViewRect,
} from "../src/index.js";

describe("raster viewport boundaries", () => {
  it.each([
    [101, 55],
    [100, 54],
    [1, 1],
  ])("tiles %i × %i once along both axes", (width, height) => {
    const out = { x: 0, y: 0, width: 0, height: 0 };
    for (const count of [2, 3]) {
      const pixels = new Uint8Array(width * height);
      for (let i = 0; i < count; ++i) {
        for (let j = 0; j < count; ++j) {
          const view = {
            x: i / count,
            y: j / count,
            width: 1 / count,
            height: 1 / count,
            normalized: true,
          };
          expect(resolveViewRect(view, width, height, out)).toBe(out);
          expect(out.x + out.width).toBeLessThanOrEqual(width);
          expect(out.y + out.height).toBeLessThanOrEqual(height);
          for (let y = out.y; y < out.y + out.height; ++y) {
            for (let x = out.x; x < out.x + out.width; ++x) {
              pixels[y * width + x]++;
            }
          }
        }
      }
      expect(pixels.every((n) => n === 1)).toBe(true);
    }
  });

  it("meets at a half-pixel boundary even when the sum rounds just below it", () => {
    const view = { x: 0.3, y: 0.3, width: 0.6, height: 0.6, normalized: true };
    const a = resolveViewRect(view, 5, 5, { ...view });
    const b = resolveViewRect(
      { ...view, x: 0.9, y: 0.9, width: 0.1, height: 0.1 },
      5,
      5,
      { ...view },
    );
    expect(a.x + a.width).toBe(b.x);
    expect(a.y + a.height).toBe(b.y);
  });

  it("rounds absolute offsets and spans separately and keeps empty spans safe", () => {
    const rect = { x: 0.5, y: 1.5, width: 2.5, height: 3.5 };
    expect(resolveViewRect(rect, 101, 55, rect)).toEqual({
      x: 1,
      y: 2,
      width: 3,
      height: 4,
    });
    for (const normalized of [true, false]) {
      resolveViewRect(
        { x: 0.5, y: 0.5, width: -1, height: 0, normalized },
        101,
        55,
        rect,
      );
      expect(rect.width).toBe(0);
      expect(rect.height).toBe(0);
    }
  });

  it("checks the picking surface, resolved spans and exact pass identity", () => {
    const viewport = {
      ...createFullscreenViewport(new OrthographicCamera()),
      x: 0.5,
      y: 0.5,
      width: 0.5,
      height: 0.5,
    };
    const out = { x: 0, y: 0, width: 0, height: 0 };
    expect(() => resolvePickViewport(viewport, 0, 55, out)).toThrow(
      /zero size/,
    );
    expect(() => resolvePickViewport(viewport, 101, 0, out)).toThrow(
      /zero size/,
    );
    expect(() => resolvePickViewport(viewport, 1, 55, out)).toThrow(
      /zero-area/,
    );
    expect(() => resolvePickViewport(viewport, 101, 1, out)).toThrow(
      /zero-area/,
    );
    expect(resolvePickViewport(viewport, 101, 55, out)).toBe(out);
    expect(out).toEqual({ x: 51, y: 28, width: 50, height: 27 });
    const pass = { viewport, rect: out };
    expect(() => requirePickPass(null, viewport, false)).toThrow(
      /no id buffer/,
    );
    expect(() => requirePickPass(pass, { ...viewport }, true)).toThrow(
      /did not draw/,
    );
    expect(requirePickPass(pass, viewport, true)).toBe(pass);
  });
});
