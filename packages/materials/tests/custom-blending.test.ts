import { describe, expect, it } from "vitest";
import { customBlending } from "../src/index.js";

describe("custom blending", () => {
  it("inherits alpha factors, copies constants and separates dynamic state from pipeline identity", () => {
    const rgba: [number, number, number, number] = [0.2, 0.4, 0.6, 0.8];
    const state = customBlending({
      src: "constant-alpha",
      dst: "one",
      constant: rgba,
    });
    rgba.fill(0);
    expect(state.constant).toEqual([0.2, 0.4, 0.6, 0.8]);
    expect(state.gpuConstant).toEqual([0.8, 0.8, 0.8, 0.8]);
    expect(state.alpha).toEqual(state.rgb);
    expect(state.pipelineKey).toBe(
      customBlending({ src: "constant-color", dst: "one" }).pipelineKey,
    );
    expect(state.pipelineKey).not.toBe(customBlending().pipelineKey);
  });
  it("normalizes factors ignored by min and max, and saturates only RGB", () => {
    const mode = customBlending({
      src: "src-alpha-saturated",
      dst: "src-alpha-saturated",
    });
    expect(mode.alpha).toMatchObject({ source: "one", dest: "one" });
    expect(
      customBlending({
        equation: "min",
        equationAlpha: "max",
        src: "constant-color",
        dst: "constant-alpha",
      }).glFactors,
    ).toEqual([1, 1, 1, 1]);
  });
  it("rejects invalid factors, equations, constants and incompatible RGB constant factors", () => {
    for (const option of [
      { src: "invalid" },
      { dst: "invalid" },
      { equation: "invalid" },
      { constant: [] },
      { constant: [0, 0, NaN, 1] },
      { constant: [1, 2, 3, 4] },
      { src: "constant-color", dst: "one-minus-constant-alpha" },
    ]) {
      expect(() =>
        customBlending(option as Parameters<typeof customBlending>[0]),
      ).toThrow(RangeError);
    }
  });
});
