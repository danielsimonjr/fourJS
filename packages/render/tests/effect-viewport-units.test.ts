import { describe, expect, it } from "vitest";
import { writeEffectViewport } from "../src/effect-pass.js";

/**
 * `viewport` inside a screen graph carries the rectangle r187's `viewport`
 * carries, so a shader that reads `viewport.y` gets the same number on both
 * engines. `writeEffectViewport` is where fourJS decides that number, and the
 * doc comment on {@link EffectDestinationRect} says the *authored* rect counts
 * its origin from the destination's bottom-left (§7a/§48), while r187's
 * `ScreenNode` copies `renderTarget.viewport` and r187's common `Renderer`
 * stores that with a top-left origin.
 *
 * These cases are the ones where the two conventions disagree, i.e. where
 * `2*y + height != target height`. They are the source-level form of the
 * browser check in `tests/browser/shader-screen-bindings-asymmetric-*`.
 */
describe("writeEffectViewport", () => {
  const write = (
    width: number,
    height: number,
    rect: { x: number; y: number; width: number; height: number },
  ) => {
    const out = new Float32Array(4);
    writeEffectViewport(out, 0, width, height, rect);
    return [...out];
  };

  it("reports the r187 render-target viewport y for the same rectangle", () => {
    // The authored rect (y = 1, height = 2) in a 6-tall destination occupies
    // readback rows 1 and 2. r187 stores the same band as y = 6 - 1 - 2 = 3.
    expect(write(6, 6, { x: 1, y: 1, width: 3, height: 2 })).toEqual([
      1, 3, 3, 2,
    ]);
  });

  it("uses destination height in the same pixel units as the authored y", () => {
    // Drawing-buffer / target pixels, not CSS pixels: a DPR-2 5 CSS-tall
    // canvas is 10 physical rows. Authored y = 2, height = 4 → top-origin y = 4.
    expect(write(12, 10, { x: 1, y: 2, width: 3, height: 4 })).toEqual([
      1, 4, 3, 4,
    ]);
  });

  it("keeps reporting the full destination when no rect is given", () => {
    const out = new Float32Array(4);
    writeEffectViewport(out, 0, 7, 5);
    expect([...out]).toEqual([0, 0, 7, 5]);
  });
});
