import { expect, it } from "vitest";
import { generateCity } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it.each([1, 0, 35])(
  "matches r187 seeded lots, sidewalk and all street-furniture inputs for %i",
  (seed) => {
    const opts = {
      seed,
      lotsX: 2,
      lotsZ: 1,
      blocksX: 1,
      blocksZ: 2,
      curbHeight: seed === 0 ? 0 : 0.2,
    };
    const generated = generateCity(opts),
      ref = reference(`seed ${seed}`);
    expect(generated.layout).toEqual(ref.layout);
    expect(generated.towers).toEqual(ref.towers);
    expect(generated.proxyMatrices).toEqual(ref.proxyMatrices);
    // r187's handoff to each street-furniture generator, before its per-part instance expansion.
    for (const key of [
      "lights",
      "signals",
      "cans",
      "benches",
      "hydrants",
      "trees",
      "people",
      "cars",
    ] as const) {
      const wrap = (v: unknown) =>
        JSON.stringify(v, (k, x: unknown) =>
          k === "elements" ? Array.from(x as ArrayLike<number>) : x,
        );
      expect(wrap(generated.furniture[key])).toBe(wrap(ref.furniture[key]));
    }
    expect(generated.sidewalks.map((m) => Array.from(m.elements))).toEqual(
      ref.sidewalks,
    );
    expect(generated.shapes.map((shape) => shape.seed)).toEqual(ref.shapeSeeds);
  },
);
it("bounds lot counts and refuses invalid sidewalk footprints", () => {
  for (const o of [
    { lot: 0 },
    { lot: 513 },
    { street: -1 },
    { curbHeight: -1 },
    { curbRadius: -1 },
    { sidewalkWidth: -1 },
    { blocksX: 5000 },
    { lotsZ: 0.5 },
    { sidewalkWidth: 100 },
  ])
    expect(() => generateCity(o)).toThrow();
});
