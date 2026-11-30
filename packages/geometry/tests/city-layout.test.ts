import { expect, it, vi } from "vitest";
import { CityGenerator } from "three/addons/generators/CityGenerator.js";
import { generateCity } from "../src/index.js";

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
      ref = new CityGenerator(opts);
    // Capture the handoff to each real upstream generator, before its per-part instance expansion.
    const sources = {
      lights: "streetlight",
      signals: "trafficlight",
      cans: "trashcan",
      benches: "bench",
      hydrants: "hydrant",
      trees: "tree",
      people: "person",
      cars: "car",
    } as const;
    const captures = Object.entries(sources).map(([key, source]) => ({
      key: key as keyof typeof sources,
      spy: vi.spyOn(ref.furniture[source], "build"),
    }));
    const sidewalks = vi.spyOn(ref.sidewalk, "build");
    try {
      ref.build();
      expect(generated.layout).toEqual(ref.layout);
      expect(generated.towers).toEqual(ref.towers);
      const proxy = ref.buildProxy();
      expect(generated.proxyMatrices).toEqual(
        proxy.instanceMatrix.array.slice(0, proxy.count * 16),
      );
      proxy.geometry.dispose();
      for (const { key, spy } of captures) {
        const wrap = (v: unknown) =>
          JSON.stringify(v, (k, x: unknown) =>
            k === "elements" ? Array.from(x as ArrayLike<number>) : x,
          );
        expect(wrap(generated.furniture[key])).toBe(wrap(spy.mock.calls[0][0]));
      }
      expect(generated.sidewalks.map((m) => Array.from(m.elements))).toEqual(
        sidewalks.mock.calls[0][0].map((m) => Array.from(m.elements)),
      );
      expect(generated.shapes.map((shape) => shape.seed)).toEqual(
        ref.generators.map((g) => g.parameters.seed),
      );
    } finally {
      ref.dispose();
      vi.restoreAllMocks();
    }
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
