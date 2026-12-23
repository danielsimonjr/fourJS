import { it, expect } from "vitest";
import { RenderTarget, cloneRenderTarget } from "../src/index.js";

it("duplicates r187 target dimensions and attachments independently of later resizes", () => {
  const source = new RenderTarget({
    width: 12,
    height: 7,
    depth: true,
    stencil: true,
    samples: 4,
  });
  const copy = cloneRenderTarget(source);
  try {
    source.resize(1, 2);
    // An r187 target copied before the source was resized keeps these values.
    expect([
      copy.width,
      copy.height,
      copy.samples,
      copy.stencil,
      copy.depth,
    ]).toEqual([12, 7, 4, true, true]);
    expect(copy.colorTexture.width).toBe(12);
    expect(copy.colorTexture.height).toBe(7);
    expect(copy.colorTexture).not.toBe(source.colorTexture);
  } finally {
    source.dispose();
    copy.dispose();
  }
});
