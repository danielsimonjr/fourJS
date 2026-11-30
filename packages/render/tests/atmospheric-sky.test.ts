import { expect, it } from "vitest";
import { AtmosphericSky, decodeFloat16 } from "../src/index.js";
it("rebakes a live HDR cube while preserving its reference and validating changes", () => {
  const sky = new AtmosphericSky({ faceSize: 1 }),
    cube = sky.texture,
    bytes = cube.data!,
    words = new Uint16Array(bytes.buffer, bytes.byteOffset);
  expect(cube.dimension).toBe("cube");
  expect(decodeFloat16(words[8])).toBeGreaterThan(60000);
  const v = cube.version;
  sky.update({ sunPosition: [1, 0, 0], showSunDisc: false });
  expect(cube.version).toBeGreaterThan(v);
  expect(sky.texture).toBe(cube);
  expect(cube.data).toBe(bytes);
  expect(decodeFloat16(words[8])).toBeLessThan(1);
  const last = cube.version;
  for (const options of [
    { sunPosition: [0, 0, 0] as const },
    { turbidity: -1 },
    { mieDirectionalG: 1 },
    { rayleigh: NaN },
  ])
    expect(() => sky.update(options)).toThrow(RangeError);
  expect(cube.version).toBe(last);
  sky.update({ rayleigh: 0, mieCoefficient: 0, sunPosition: [0, -1, 0] });
  expect(decodeFloat16(words[0])).toBeCloseTo(0.004, 5);
  sky.dispose();
  expect(() => sky.update({})).toThrow(/disposed/);
  expect(() => new AtmosphericSky({ faceSize: 0 })).toThrow(RangeError);
});
