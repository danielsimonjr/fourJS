import { expect, it } from "vitest";
import { createIesTexture } from "../src/index.js";
it("encodes linear half-float intensity and repeats azimuth only", () => {
  const source = { width: 2, height: 1, data: Float32Array.of(0, 0.5) };
  const t = createIesTexture(source);
  expect(t.wrapS).toBe("clamp-to-edge");
  expect(t.wrapT).toBe("repeat");
  expect(Array.from(new Uint16Array(t.data!.buffer))).toEqual([
    0, 0, 0, 0x3c00, 0x3800, 0x3800, 0x3800, 0x3c00,
  ]);
  expect(() => createIesTexture({ ...source, height: 2 })).toThrow(
    /dimensions/,
  );
  expect(() =>
    createIesTexture({ ...source, data: Float32Array.of(0, NaN) }),
  ).toThrow(/intensity/);
});
