import { expect, it } from "vitest";
import { streetTreeGeometry } from "../src/city-street-tree.js";
import {
  streetlightGeometry,
  trafficlightGeometry,
  trashcanGeometry,
  benchGeometry,
  hydrantGeometry,
} from "../src/city-furniture.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it.each([
  ["streetlight", streetlightGeometry],
  ["street tree", streetTreeGeometry],
  ["trafficlight", trafficlightGeometry],
  ["can", trashcanGeometry],
  ["bench", benchGeometry],
  ["hydrant", hydrantGeometry],
] as const)("matches r187 %s triangles and material regions", (name, make) => {
  const g = make();
  try {
    const ref = recording(name);
    const indices = g.indices!,
      upstream = ref.index;
    expect(indices.length).toBe(upstream.length);
    for (let i = 0; i < indices.length; i += 3) {
      // Equivalent cyclic corner orders preserve the winding of each ring triangle.
      const first = [indices[i], indices[i + 1], indices[i + 2]].indexOf(
        upstream[i],
      );
      if (
        first < 0 ||
        indices[i + ((first + 1) % 3)] !== upstream[i + 1] ||
        indices[i + ((first + 2) % 3)] !== upstream[i + 2]
      )
        throw new Error(
          "Triangle winding or vertex indices differ at " + String(i),
        );
    }
    expect(g.getAttribute("partId")!.array).toEqual(ref.partId);
    for (const [actual, expected] of [
      [g.positions, ref.position],
      [g.normals!, ref.normal],
      [g.uvs!, ref.uv],
    ] as const) {
      expect(actual.length).toBe(expected.length);
      let max = 0;
      for (let i = 0; i < actual.length; i++)
        max = Math.max(max, Math.abs(actual[i] - expected[i]));
      expect(max).toBeLessThan(0.000001);
    }
  } finally {
    g.dispose();
  }
});
it("validates the dimensions of each furniture family", () => {
  for (const build of [
    () => streetlightGeometry({ height: 0 }),
    () => trafficlightGeometry({ reach: NaN }),
    () => trashcanGeometry({ radius: -1 }),
    () => benchGeometry({ length: Infinity }),
    () => hydrantGeometry({ radius: -1 }),
  ])
    expect(build).toThrow();
});
