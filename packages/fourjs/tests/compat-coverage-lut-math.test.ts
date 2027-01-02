import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyColorTransform,
  createDefaultParams,
  evaluateSpline,
  exportLUTCanvas,
  parseCubeFormat,
} from "../src/compat/addons/inspector/extensions/color-grading/LUTMath.js";

afterEach(() => vi.unstubAllGlobals());

describe("LUT math edge inputs", () => {
  it("treats an empty curve as identity and one point as a constant", () => {
    expect(evaluateSpline([], 2)).toBe(1);
    expect(evaluateSpline(undefined as unknown as [], 0.25)).toBe(0.25);
    expect(evaluateSpline([{ x: 0.5, y: 0.75 }], 0.1)).toBe(0.75);
  });

  it("reads missing color components as zero", () => {
    expect(applyColorTransform(new Float32Array([0.5]))).toEqual([0.5, 0, 0]);
    expect(
      applyColorTransform(new Float32Array(), { brightness: 0.25 }),
    ).toEqual([0.25, 0.25, 0.25]);
  });

  it("leaves negative channels alone under gamma and accepts no curves", () => {
    const params = {
      gamma: { r: 1, g: 0, b: 0, master: 0 },
      offset: { r: 0, g: 0.5, b: 0, master: 0 },
      curves: undefined as unknown as ReturnType<
        typeof createDefaultParams
      >["curves"],
    };
    expect(applyColorTransform([-0.5, 0, 0], params)).toEqual([0, 0.5, 0]);
  });

  it("keeps HDR value when only the hue changes", () => {
    const result = applyColorTransform([2, 0, 0], { hue: 120 });
    expect(result).toEqual([0, 1, 0]);
    expect(applyColorTransform([1, 0, 0], { hue: 120 })).toEqual([0, 1, 0]);
    const curves = undefined as unknown as ReturnType<
      typeof createDefaultParams
    >["curves"];
    // Without the HDR rescale the blue channel would stay at 0.25.
    const hdr = applyColorTransform([2, 0.5, 0], { hue: 120, curves });
    expect(hdr[0]).toBeCloseTo(0);
    expect(hdr[1]).toBeCloseTo(1);
    expect(hdr[2]).toBeCloseTo(0.5);
  });

  it("reads a cube file without a title", () => {
    const cube = "LUT_3D_SIZE 2\n" + "0 0 0\n".repeat(8);
    expect(parseCubeFormat(cube).title).toBe("");
  });

  it("draws short data as black through the global document", () => {
    const put = vi.fn();
    vi.stubGlobal("document", {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => ({
          createImageData: (width: number, height: number) => ({
            data: new Uint8ClampedArray(4 * width * height),
          }),
          putImageData: put,
        }),
      }),
    });
    const canvas = exportLUTCanvas(new Float32Array([1]), 2);
    expect(canvas.width).toBe(4);
    const image = put.mock.calls[0]?.[0] as { data: Uint8ClampedArray };
    expect(Array.from(image.data.subarray(0, 8))).toEqual([
      255, 0, 0, 255, 0, 0, 0, 255,
    ]);
  });

  it("returns a sized placeholder without a document", () => {
    const canvas = exportLUTCanvas(new Float32Array(24), 2);
    expect([canvas.width, canvas.height]).toEqual([4, 2]);
    expect(canvas.getContext("2d")).toBeNull();
  });
});
