import { expect, it } from "vitest";
import { Matrix4 as TM, InstancedMesh } from "three";
import { Matrix4 } from "@fourjs/math";
import { PersonGenerator } from "three/addons/generators/city/PersonGenerator.js";
import {
  pedestrianGeometry,
  pedestrianInstances,
} from "../src/city-pedestrian.js";
it.each([1.75, 1.9])(
  "matches both r187 pedestrian poses and seeded batches at height %s",
  (height) => {
    const source = new PersonGenerator({ height });
    const positions = Array.from({ length: 12 }, (_, i) =>
      new Matrix4().makeTranslation(i, 0, 2 * i),
    );
    const group = source.build(
        positions.map((m) => new TM().fromArray(m.elements)),
      ),
      native = pedestrianInstances(positions);
    try {
      for (const [i, pose] of (["walk", "stand"] as const).entries()) {
        const g = pedestrianGeometry(pose, height),
          mesh = group.children[i] as InstancedMesh,
          ref = mesh.geometry;
        try {
          expect(g.vertexCount).toBe(ref.attributes.position.count);
          // Loft caps store duplicate corners in different cyclic orders. Compare complete
          // position/normal/UV tuples within each material region.
          const upstream = ref.attributes;
          for (let a = 0; a < g.vertexCount; a++) {
            let matched = false;
            for (let b = 0; b < g.vertexCount && !matched; b++) {
              if (
                g.getAttribute("partId")!.array[a] !== upstream.partId.array[b]
              )
                continue;
              matched = (
                [
                  [g.positions, upstream.position.array, 3],
                  [g.normals!, upstream.normal.array, 3],
                  [g.uvs!, upstream.uv.array, 2],
                ] as const
              ).every(([actual, reference, size]) => {
                for (let k = 0; k < size; k++)
                  if (
                    Math.abs(actual[a * size + k] - reference[b * size + k]) >
                    0.00001
                  )
                    return false;
                return true;
              });
            }
            if (!matched)
              throw new Error("Unmatched pedestrian vertex " + String(a));
          }
          expect(g.getAttribute("partId")!.array).toEqual(
            ref.attributes.partId.array,
          );
          expect(native[pose].seeds).toEqual(
            Array.from(ref.attributes.personSeed.array).slice(0, mesh.count),
          );
          expect(mesh.instanceMatrix.array.slice(0, mesh.count * 16)).toEqual(
            Float32Array.from(
              native[pose].matrices.flatMap((m) => Array.from(m.elements)),
            ),
          );
        } finally {
          g.dispose();
        }
      }
    } finally {
      source.dispose();
    }
  },
);
it("refuses invalid dimensions", () => {
  expect(() => pedestrianGeometry("walk", 0)).toThrow();
  expect(() => pedestrianGeometry("other" as "walk")).toThrow();
});
