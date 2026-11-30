import { expect, it } from "vitest";
import { ExtrudeGeometry } from "three";
import { extrudeGeometry } from "../src/index.js";

it("builds the r187 default beveled square around the native depth origin", () => {
  const native = extrudeGeometry();
  const reference = new ExtrudeGeometry();
  const points = (positions, offset) => {
    const result = new Set();
    for (let i = 0; i < positions.length; i += 3) {
      result.add(
        [positions[i], positions[i + 1], positions[i + 2] + offset]
          .map((v) => Math.round(v * 1e5))
          .join(","),
      );
    }
    return result;
  };
  expect(points(native.positions, 0.5)).toEqual(
    points(reference.attributes.position.array, 0),
  );
  expect(native.groups.map((g) => [g.materialIndex, g.count])).toEqual(
    reference.groups.map((g) => [g.materialIndex, g.count]),
  );
  native.dispose();
  reference.dispose();
});
