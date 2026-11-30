import { parseSvgDocument } from "@fourjs/geometry";
import { afterEach, expect, it, vi } from "vitest";
import { bakeSvgFillTexture } from "../src/svg-fill-texture.js";
const stop = { addColorStop: vi.fn() };
const ctx = {
  createLinearGradient: () => stop,
  createRadialGradient: () => stop,
  setTransform: vi.fn(),
  fillRect: vi.fn(),
  getImageData: (_x: number, _y: number, w: number, h: number) => ({
    data: new Uint8ClampedArray(w * h * 4),
  }),
};
afterEach(() => vi.unstubAllGlobals());
function doc(
  def: string,
  path = '<rect width="10" height="4" fill="url(#g)"/>',
) {
  return parseSvgDocument(`<svg><defs>${def}</defs>${path}</svg>`);
}
it("maps linear and radial document coordinates and allocates independently owned textures", () => {
  vi.stubGlobal("document", {
    createElement: () => ({ getContext: () => ctx }),
  });
  for (const def of [
    '<linearGradient id="g" spreadMethod="repeat"><stop stop-color="red" stop-opacity=".25"/></linearGradient>',
    '<radialGradient id="g" gradientTransform="translate(.1)" spreadMethod="reflect"><stop/></radialGradient>',
  ]) {
    const svg = doc(def);
    const { texture, matrix } = bakeSvgFillTexture(svg, svg.paths[0], 32)!;
    expect(texture.width).toBe(32);
    expect(matrix.elements.every(Number.isFinite)).toBe(true);
    texture.dispose();
  }
  expect(stop.addColorStop).toHaveBeenCalledWith(0, "rgba(255,0,0,0.25)");
});
it("handles empty spans, absent paints, missing contexts, worker surfaces and degenerate axes", () => {
  const svg = doc(
    '<linearGradient id="g" gradientUnits="userSpaceOnUse"><stop/></linearGradient>',
  );
  const entry = svg.paths[0];
  expect(() => bakeSvgFillTexture(svg, entry, -1)).toThrow(RangeError);
  expect(bakeSvgFillTexture(svg, { ...entry, fill: "red" })).toBeUndefined();
  expect(() => bakeSvgFillTexture(svg, entry)).toThrow(/canvas/);
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      getContext() {
        return null;
      }
    },
  );
  expect(() => bakeSvgFillTexture(svg, entry)).toThrow(/context/);
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      getContext() {
        return ctx;
      }
    },
  );
  const { transform: _, ...withoutTransform } = entry;
  const baked = bakeSvgFillTexture(svg, withoutTransform);
  expect(baked?.texture.wrap).toBe("clamp-to-edge");
  baked?.texture.dispose();
  const flat = doc('<radialGradient id="g" r="0"><stop/></radialGradient>');
  expect(bakeSvgFillTexture(flat, flat.paths[0])).toBeUndefined();
  const empty = doc(
    '<radialGradient id="g"><stop/></radialGradient>',
    '<path d="M0 0" fill="url(#g)"/>',
  );
  expect(bakeSvgFillTexture(empty, empty.paths[0])).toBeUndefined();
});
