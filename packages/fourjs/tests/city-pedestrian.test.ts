import { expect, it } from "vitest";
import { Matrix4 } from "@fourjs/math";
import {
  pedestrianGeometry,
  pedestrianInstances,
} from "../src/city-pedestrian.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it.each([1.75, 1.9])(
  "matches both r187 pedestrian poses and seeded batches at height %s",
  (height) => {
    const r187 = recording.inOrder(`pedestrians of height ${height}`);
    const positions = Array.from({ length: 12 }, (_, i) =>
      new Matrix4().makeTranslation(i, 0, 2 * i),
    );
    const native = pedestrianInstances(positions);
    for (const pose of ["walk", "stand"] as const) {
      const g = pedestrianGeometry(pose, height),
        upstream = r187("pose");
      try {
        expect(g.vertexCount).toBe(upstream.position.length / 3);
        // Loft caps store duplicate corners in different cyclic orders. Compare complete
        // position/normal/UV tuples within each material region.
        for (let a = 0; a < g.vertexCount; a++) {
          let matched = false;
          for (let b = 0; b < g.vertexCount && !matched; b++) {
            if (g.getAttribute("partId")!.array[a] !== upstream.partId[b])
              continue;
            matched = (
              [
                [g.positions, upstream.position, 3],
                [g.normals!, upstream.normal, 3],
                [g.uvs!, upstream.uv, 2],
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
        expect(g.getAttribute("partId")!.array).toEqual(upstream.partId);
        expect(native[pose].seeds).toEqual(upstream.seeds);
        expect(
          Float32Array.from(
            native[pose].matrices.flatMap((m) => Array.from(m.elements)),
          ),
        ).toEqual(upstream.matrices);
      } finally {
        g.dispose();
      }
    }
  },
);
it("refuses invalid dimensions", () => {
  expect(() => pedestrianGeometry("walk", 0)).toThrow();
  expect(() => pedestrianGeometry("other" as "walk")).toThrow();
});
