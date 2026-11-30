import { expect, it } from "vitest";
import { RenderTarget, validateColorAttachments } from "../src/index.js";
it("rejects invalid counts, duplicate or mismatched targets and unsupported color formats", () => {
  const make = (
    width = 2,
    format: "rgba8" | "rgba16float" | "rgba32float" = "rgba8",
  ) => new RenderTarget({ width, height: 2, format });
  const a = make(),
    b = make(2, "rgba16float"),
    wide = make(3),
    unsupported = make(2, "rgba32float"),
    disposed = make();
  disposed.dispose();
  try {
    expect(() => validateColorAttachments([a, b])).not.toThrow();
    for (const values of [
      [],
      [a, a],
      [a, a, a, a, a],
      [a, wide],
      [a, unsupported],
      [disposed],
    ])
      expect(() => validateColorAttachments(values)).toThrow();
  } finally {
    [a, b, wide, unsupported].forEach((t) => t.dispose());
  }
});
