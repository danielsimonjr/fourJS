import { expect, it } from "vitest";
import { createColorEnvironment } from "../src/color-environment.js";

it("stores the same linear HDR radiance in every cube direction", () => {
  for (const [texture, rgb] of [
    [createColorEnvironment(), [0x3c00, 0x3c00, 0x3c00]],
    [createColorEnvironment([0.25, 0, 2]), [0x3400, 0, 0x4000]],
  ] as const) {
    expect(texture.dimension).toBe("cube");
    expect(texture.colorSpace).toBe("linear");
    expect(texture.format).toBe("rgba16float");
    expect(
      Array.from(new Uint16Array(texture.data!.buffer as ArrayBuffer)),
    ).toEqual(Array.from({ length: 6 }, () => [...rgb, 0x3c00]).flat());
    texture.dispose();
    expect(texture.disposed).toBe(true);
  }
});
