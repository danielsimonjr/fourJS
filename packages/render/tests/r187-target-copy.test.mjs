import * as T from "three";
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
  const other = new T.RenderTarget(12, 7, {
    depthBuffer: true,
    stencilBuffer: true,
    samples: 4,
  });
  const copy = cloneRenderTarget(source),
    ref = new T.RenderTarget();
  try {
    ref.copy(other);
    source.resize(1, 2);
    other.setSize(1, 2);
    expect([
      copy.width,
      copy.height,
      copy.samples,
      copy.stencil,
      copy.depth,
    ]).toEqual([
      ref.width,
      ref.height,
      ref.samples,
      ref.stencilBuffer,
      ref.depthBuffer,
    ]);
    expect(copy.colorTexture.width).toBe(ref.texture.image.width);
    expect(copy.colorTexture.height).toBe(ref.texture.image.height);
    expect(copy.colorTexture).not.toBe(source.colorTexture);
  } finally {
    source.dispose();
    other.dispose();
    copy.dispose();
    ref.dispose();
  }
});
