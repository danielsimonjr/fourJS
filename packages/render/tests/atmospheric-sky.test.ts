import { expect, it } from "vitest";
import { AtmosphericSky, decodeFloat16 } from "../src/index.js";
it("rebakes a live HDR cube while preserving its reference and validating changes", () => {
  const sky = new AtmosphericSky({ faceSize: 1, cloudCoverage: 0 }),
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
it("moves cloud banks deterministically on a bound texture and leaves the lower hemisphere clear", () => {
  const sky = new AtmosphericSky({
    faceSize: 7,
    sunPosition: [1, 0.5, 0],
    cloudCoverage: 0.85,
    cloudSpeed: 0.00012,
  });
  const bytes = sky.texture.data!,
    start = bytes.slice(),
    stride = 7 * 7 * 8,
    lower = start.slice(3 * stride, 4 * stride);
  sky.update({ time: 8 });
  expect(bytes).not.toEqual(start);
  expect(bytes.slice(3 * stride, 4 * stride)).toEqual(lower);
  sky.update({ time: 0 });
  expect(bytes).toEqual(start);
  sky.update({ cloudDensity: 0 });
  const clear = bytes.slice();
  sky.update({ cloudDensity: 1, cloudCoverage: 0, time: 100 });
  expect(bytes).toEqual(clear);
  const version = sky.texture.version;
  for (const invalid of [
    { cloudCoverage: -0.1 },
    { cloudElevation: 2 },
    { cloudScale: -1 },
    { cloudDensity: Infinity },
    { time: NaN },
  ])
    expect(() => sky.update(invalid)).toThrow(/cloud/);
  expect(sky.texture.version).toBe(version);
  sky.dispose();
});

it("scales direct radiance separately from scattering, retains boolean endpoints and saturates the HDR cube", () => {
  const sky = new AtmosphericSky({ faceSize: 1, cloudCoverage: 0 });
  const words = new Uint16Array(sky.texture.data!.buffer);
  const sample = (strength: boolean | number) => {
    sky.update({ showSunDisc: strength });
    return [decodeFloat16(words[8]), decodeFloat16(words[0])];
  };
  const zero = sample(false),
    one = sample(true);
  expect(sample(0)).toEqual(zero);
  expect(sample(1)).toEqual(one);
  const partial = sample(0.25);
  expect(
    Math.abs(partial[0] - (zero[0] + (one[0] - zero[0]) * 0.25)),
  ).toBeLessThan(8);
  expect(partial[1]).toBe(zero[1]);
  expect(sample(Number.MAX_VALUE)[0]).toBe(65504);
  const version = sky.texture.version;
  for (const invalid of [-1, Infinity, NaN])
    expect(() => sample(invalid)).toThrow(/disc/);
  expect(sky.texture.version).toBe(version);
  sky.dispose();
});
