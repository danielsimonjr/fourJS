import { expect, it } from "vitest";
import { Matrix4 } from "three";
import { StreetTreeGenerator } from "three/addons/generators/city/StreetTreeGenerator.js";
import { streetTreeGeometry } from "../src/city-street-tree.js";
import { StreetlightGenerator } from "three/addons/generators/city/StreetlightGenerator.js";
import { TrafficlightGenerator } from "three/addons/generators/city/TrafficlightGenerator.js";
import { TrashcanGenerator } from "three/addons/generators/city/TrashcanGenerator.js";
import { BenchGenerator } from "three/addons/generators/city/BenchGenerator.js";
import { HydrantGenerator } from "three/addons/generators/city/HydrantGenerator.js";
import {
  streetlightGeometry,
  trafficlightGeometry,
  trashcanGeometry,
  benchGeometry,
  hydrantGeometry,
} from "../src/city-furniture.js";
it.each([
  ["streetlight", streetlightGeometry, StreetlightGenerator],
  ["street tree", streetTreeGeometry, StreetTreeGenerator],
  ["trafficlight", trafficlightGeometry, TrafficlightGenerator],
  ["can", trashcanGeometry, TrashcanGenerator],
  ["bench", benchGeometry, BenchGenerator],
  ["hydrant", hydrantGeometry, HydrantGenerator],
] as const)(
  "matches r187 %s triangles and material regions",
  (_, make, Generator) => {
    const g = make(),
      generator = new Generator(),
      mesh = generator.build([new Matrix4()]);
    try {
      const ref = mesh.geometry;
      const indices = g.indices!,
        upstream = ref.index!.array;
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
      expect(g.getAttribute("partId")!.array).toEqual(
        ref.attributes.partId.array,
      );
      for (const [actual, expected] of [
        [g.positions, ref.attributes.position.array],
        [g.normals!, ref.attributes.normal.array],
        [g.uvs!, ref.attributes.uv.array],
      ] as const) {
        expect(actual.length).toBe(expected.length);
        let max = 0;
        for (let i = 0; i < actual.length; i++)
          max = Math.max(max, Math.abs(actual[i] - expected[i]));
        expect(max).toBeLessThan(0.000001);
      }
    } finally {
      g.dispose();
      generator.dispose();
    }
  },
);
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
