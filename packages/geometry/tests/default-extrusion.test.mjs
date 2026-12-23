import { expect, it } from "vitest";
import { extrudeGeometry } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("builds the r187 default beveled square around the native depth origin", () => {
  const native = extrudeGeometry();
  const r187 = reference("default");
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
  expect(points(native.positions, 0.5)).toEqual(points(r187.positions, 0));
  expect(native.groups.map((g) => [g.materialIndex, g.count])).toEqual(
    r187.groups,
  );
  native.dispose();
});
