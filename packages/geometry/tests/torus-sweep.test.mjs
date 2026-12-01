import { expect, it } from "vitest";
import { TorusGeometry } from "three";
import { torusGeometry } from "../src/index.js";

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
    const ref = new TorusGeometry(
      2,
      0.3,
      radialSegments,
      tubularSegments,
      arc,
      thetaStart,
      thetaLength,
    );
    for (const [values, attribute] of [
      [native.positions, ref.attributes.position],
      [native.normals, ref.attributes.normal],
    ]) {
      for (let i = 0; i < attribute.count; i++) {
        expect(values[i * 3]).toBeCloseTo(attribute.getX(i), 6);
        expect(values[i * 3 + 1]).toBeCloseTo(attribute.getZ(i), 6);
        expect(values[i * 3 + 2]).toBeCloseTo(attribute.getY(i), 6);
      }
    }
    expect(native.uvs).toEqual(ref.attributes.uv.array);
    native.dispose();
    ref.dispose();
  },
);

it("rejects nonfinite sweep angles", () => {
  for (const name of ["arc", "thetaStart", "thetaLength"])
    expect(() => torusGeometry({ [name]: Infinity })).toThrow("finite");
});
