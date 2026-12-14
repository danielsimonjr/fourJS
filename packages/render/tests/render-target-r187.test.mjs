import { expect, it } from "vitest";
import {
  WebGLRenderTarget,
  WebGLArrayRenderTarget,
  WebGL3DRenderTarget,
} from "three";
import {
  RenderTarget,
  Texture,
  resolveTextureRegionCopy,
} from "../src/index.js";

it.each([false, true])(
  "tracks stable attachments, size and invalidation with depth %s",
  (depth) => {
    const ref = new WebGLRenderTarget(7, 5, { depthBuffer: depth, samples: 4 });
    const native = new RenderTarget({ width: 7, height: 5, depth, samples: 4 });
    const captured = native.colorTexture,
      texture = ref.texture;
    let releases = 0;
    ref.addEventListener("dispose", () => releases++);
    try {
      expect(native.depth).toBe(ref.depthBuffer);
      expect(native.stencil).toBe(ref.stencilBuffer);
      expect(native.samples).toBe(ref.samples);
      for (const [width, height] of [
        [3, 9],
        [11, 2],
        [1, 1],
      ]) {
        ref.setSize(width, height);
        native.resize(width, height);
        expect(native.colorTexture).toBe(captured);
        expect(ref.texture).toBe(texture);
        expect([captured.width, captured.height]).toEqual([width, height]);
        expect([texture.image.width, texture.image.height]).toEqual([
          width,
          height,
        ]);
        expect(native.version).toBe(releases);
      }
      ref.setSize(1, 1);
      native.resize(1, 1);
      expect(releases).toBe(3);
      expect(native.version).toBe(4);
      native.dispose();
      expect(captured.disposed).toBe(true);
      expect(() => native.resize(1, 1)).toThrow(/disposal/);
    } finally {
      native.dispose();
      ref.dispose();
    }
  },
);

it.each(["array", "3d"])(
  "selects a valid %s texture slice at each mip for a 2D destination",
  (dimension) => {
    const reference =
      dimension === "array"
        ? new WebGLArrayRenderTarget(8, 4, 4)
        : new WebGL3DRenderTarget(8, 4, 4);
    const { width, height, depth } = reference.texture.image;
    const texture = new Texture({
      dimension,
      width,
      height,
      depth,
      mipmaps: true,
    });
    try {
      expect([width, height, depth]).toEqual([8, 4, 4]);
      for (let sourceMip = 0; sourceMip <= 3; sourceMip++) {
        const layers = dimension === "array" ? 4 : Math.max(1, 4 >> sourceMip);
        const w = 8 >> sourceMip,
          h = Math.max(1, 4 >> sourceMip);
        const target = new RenderTarget({ width: w, height: h, depth: false });
        try {
          const copy = (z) =>
            resolveTextureRegionCopy(texture, target, {
              sourceMip,
              sourceOrigin: [0, 0, z],
            });
          expect(copy(layers - 1).extent).toEqual([w, h, 1]);
          expect(() => copy(layers)).toThrow();
        } finally {
          target.dispose();
        }
      }
    } finally {
      texture.dispose();
      reference.dispose();
    }
  },
);
