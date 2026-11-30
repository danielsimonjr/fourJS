import { expect, it } from "vitest";
import {
  createSceneTransitionPass,
  RenderTarget,
  validateEffectRenderPass,
} from "../src/index.js";
it("builds valid render graph descriptors for every transition and rejects invalid settings", () => {
  const from = new RenderTarget({ width: 2, height: 2 }),
    to = new RenderTarget({ width: 2, height: 2 });
  try {
    for (const mask of [undefined, from.colorTexture])
      for (const threshold of [0, 0.3])
        for (const progress of [0, 0.25, 1]) {
          const pass = createSceneTransitionPass({
            from,
            to,
            mask,
            progress,
            threshold,
          });
          expect(() => validateEffectRenderPass(pass)).not.toThrow();
          if (progress === 0 || progress === 1)
            expect(pass.source).toBe((progress === 0 ? from : to).colorTexture);
        }
    for (const [progress, threshold] of [
      [NaN, 1],
      [2, 0.5],
      [0.5, -1],
      [0.5, Infinity],
    ])
      expect(() =>
        createSceneTransitionPass({ from, to, progress, threshold }),
      ).toThrow(RangeError);
  } finally {
    from.dispose();
    to.dispose();
  }
});
