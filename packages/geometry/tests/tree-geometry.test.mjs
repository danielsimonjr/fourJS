import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { treeGeometry } from "../src/tree-geometry.ts";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

/** The array type, length and hash of its bytes. */
function digest(array) {
  return {
    type: array.constructor.name,
    length: array.length,
    sha256: createHash("sha256")
      .update(new Uint8Array(array.buffer, array.byteOffset, array.byteLength))
      .digest("hex"),
  };
}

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
  const ref = reference(`tree ${JSON.stringify(options)}`);
  const geo = treeGeometry(options);
  try {
    expect(digest(geo.positions)).toEqual(ref.position);
    expect(digest(geo.normals)).toEqual(ref.normal);
    expect(digest(geo.indices)).toEqual(ref.index);
    for (const end of ["min", "max"])
      for (const axis of ["x", "y", "z"])
        expect(geo.bounds[end][axis]).toBe(ref.bounds[end][axis]);
  } finally {
    geo.dispose();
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
