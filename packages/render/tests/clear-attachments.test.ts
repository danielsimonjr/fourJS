import { expect, it } from "vitest";
import { RenderTarget, validateAttachmentClear } from "../src/index.js";
it("validates attachment presence and clear value domains", () => {
  const t = new RenderTarget({ width: 2, height: 2, stencil: true }),
    plain = new RenderTarget({ width: 2, height: 2, depth: false });
  expect(() =>
    validateAttachmentClear(t, {
      color: [-2, 3, 0, 1],
      depth: 0,
      stencil: 255,
    }),
  ).not.toThrow();
  for (const depth of [Infinity, -1, 1.1])
    expect(() => validateAttachmentClear(t, { depth })).toThrow(RangeError);
  for (const stencil of [0.5, -1, 256])
    expect(() => validateAttachmentClear(t, { stencil })).toThrow(RangeError);
  expect(() => validateAttachmentClear(t, { color: [0, 0, NaN, 1] })).toThrow(
    RangeError,
  );
  expect(() => validateAttachmentClear(plain, { depth: 1 })).toThrow(
    RangeError,
  );
  expect(() => validateAttachmentClear(plain, { stencil: 0 })).toThrow(
    RangeError,
  );
  plain.dispose();
  expect(() => validateAttachmentClear(plain, {})).toThrow(/disposed/);
  t.dispose();
});
