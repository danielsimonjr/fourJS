import { expect, it } from "vitest";
import { ImprovedNoise } from "three/addons/math/ImprovedNoise.js";
import { SimplexNoise as Reference } from "three/addons/math/SimplexNoise.js";
import { SimplexNoise, improvedNoise } from "../src/index.js";
function generator(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
it("agrees with r187 improved Perlin and simplex evaluations across positive and negative coordinates", () => {
  const p = new ImprovedNoise(),
    s = new SimplexNoise(generator(734)),
    ref = new Reference({ random: generator(734) }),
    coord = generator(123);
  for (let i = 0; i < 500; i++) {
    const x = coord() * 20 - 10,
      y = coord() * 20 - 10,
      z = coord() * 20 - 10,
      w = coord() * 20 - 10;
    expect(improvedNoise(x, y, z)).toBeCloseTo(p.noise(x, y, z), 12);
    expect(s.sample2(x, y)).toBeCloseTo(ref.noise(x, y), 12);
    expect(s.sample3(x, y, z)).toBeCloseTo(ref.noise3d(x, y, z), 12);
    expect(s.sample4(x, y, z, w)).toBeCloseTo(ref.noise4d(x, y, z, w), 12);
  }
});
it("is deterministic by default, periodic on the Perlin lattice and continuous across simplex boundaries", () => {
  const a = new SimplexNoise(),
    b = new SimplexNoise();
  expect(a.sample4(-0.3, 0.3, 1, 70)).toBe(b.sample4(-0.3, 0.3, 1, 70));
  expect(improvedNoise(-0.375, 5.5, 0.25)).toBe(
    improvedNoise(255.625, 5.5, 0.25),
  );
  expect(improvedNoise(1, -2, 7)).toBe(0);
  expect(a.sample3(0.25, 0.25, 0.25)).toBeCloseTo(
    a.sample3(0.25, 0.25 + 1e-8, 0.25),
    6,
  );
  expect(() => new SimplexNoise(() => 1)).toThrow(RangeError);
});
