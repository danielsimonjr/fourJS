import { expect, it } from "vitest";
import {
  RenderTarget,
  Texture,
  resolveTextureRegionCopy,
} from "../src/index.js";

it.each([false, true])(
  "tracks stable attachments, size and invalidation with depth %s",
  (depth) => {
    const native = new RenderTarget({ width: 7, height: 5, depth, samples: 4 });
    const captured = native.colorTexture;
    // r187 WebGLRenderTarget releases its storage once per changed size.
    let releases = 0;
    try {
      expect(native.depth).toBe(depth);
      expect(native.stencil).toBe(false);
      expect(native.samples).toBe(4);
      for (const [width, height] of [
        [3, 9],
        [11, 2],
        [1, 1],
      ]) {
        native.resize(width, height);
        expect(native.colorTexture).toBe(captured);
        expect([captured.width, captured.height]).toEqual([width, height]);
        expect(native.version).toBe(++releases);
      }
      // r187 keeps its storage when the size is unchanged; fourJS revises it.
      native.resize(1, 1);
      expect(native.version).toBe(4);
      native.dispose();
      expect(captured.disposed).toBe(true);
      expect(() => native.resize(1, 1)).toThrow(/disposal/);
    } finally {
      native.dispose();
    }
  },
);

it.each(["array", "3d"])(
  "selects a valid %s texture slice at each mip for a 2D destination",
  (dimension) => {
    const texture = new Texture({
      dimension,
      width: 8,
      height: 4,
      depth: 4,
      mipmaps: true,
    });
    try {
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
    }
  },
);
