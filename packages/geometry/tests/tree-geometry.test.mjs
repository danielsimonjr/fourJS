import { expect, it } from "vitest";
import { TreeGenerator } from "three/addons/generators/TreeGenerator.js";
import { treeGeometry } from "../src/tree-geometry.ts";

it.each([
  {},
  { seed: 0 },
  {
    seed: 87,
    levels: 5,
    children: [4, 7, 5, 10],
    lengthVariance: 0.4,
    branchLengthFalloff: 0.1,
  },
  { levels: 2, children: [0], rootFlare: 0, gnarl: [0], upPull: 0 },
  {
    levels: 5,
    children: [9],
    trunkClear: 0.52,
    radialSegments: 7,
    lengthRatio: 0.87,
  },
  { minLength: 20, rootFlare: 1, radialSegments: 3 },
])("matches r187 positions, normals and indices for %j", (options) => {
  const generator = new TreeGenerator();
  Object.assign(generator.parameters, options);
  const ref = generator.build(),
    geo = treeGeometry(options);
  try {
    for (const [actual, expected] of [
      [geo.positions, ref.geometry.attributes.position.array],
      [geo.normals, ref.geometry.attributes.normal.array],
      [geo.indices, ref.geometry.index.array],
    ]) {
      expect(actual.constructor).toBe(expected.constructor);
      expect(
        Buffer.from(actual.buffer).equals(Buffer.from(expected.buffer)),
      ).toBe(true);
    }
    ref.geometry.computeBoundingBox();
    for (const end of ["min", "max"])
      for (const axis of ["x", "y", "z"])
        expect(geo.bounds[end][axis]).toBe(ref.geometry.boundingBox[end][axis]);
  } finally {
    geo.dispose();
    ref.geometry.dispose();
    ref.material.dispose();
  }
});
it("rejects unsafe, empty and non-finite growth options before allocating buffers", () => {
  for (const opts of [
    { levels: 0 },
    { levels: 129 },
    { gnarl: [] },
    { trunkRadius: NaN },
    { children: [-0.5] },
    { radialSegments: 2 },
    { radiusExponent: 0 },
    { sectionLength: 0 },
    { flareFrac: 0 },
    { radialSegments: 5000000 },
  ])
    expect(() => treeGeometry(opts)).toThrow(RangeError);
});
