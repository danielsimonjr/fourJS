import { expect, it } from "vitest";
import { torusGeometry } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it.each([
  [2, -0.4, 1.3, 5, 7],
  [0.7, 0.4, 0.9, 1, 1],
  [-1.3, 0.2, -0.5, 1, 2],
  [0, 1, 0, 5, 7],
  [3, 2, -4, 5, 7],
])(
  "matches r187 torus sweep %s, %s, %s in native Y-up coordinates",
  (arc, thetaStart, thetaLength, radialSegments, tubularSegments) => {
    const native = torusGeometry({
      radius: 2,
      tubeRadius: 0.3,
      radialSegments,
      tubularSegments,
      arc,
      thetaStart,
      thetaLength,
    });
    const ref = reference(`arc ${arc}, theta ${thetaStart} by ${thetaLength}`);
    for (const [values, expected] of [
      [native.positions, ref.position],
      [native.normals, ref.normal],
    ]) {
      for (let i = 0; i < expected.length; i += 3) {
        expect(values[i]).toBeCloseTo(expected[i], 6);
        expect(values[i + 1]).toBeCloseTo(expected[i + 2], 6);
        expect(values[i + 2]).toBeCloseTo(expected[i + 1], 6);
      }
    }
    expect(native.uvs).toEqual(ref.uv);
    native.dispose();
  },
);

it("rejects nonfinite sweep angles", () => {
  for (const name of ["arc", "thetaStart", "thetaLength"])
    expect(() => torusGeometry({ [name]: Infinity })).toThrow("finite");
});
