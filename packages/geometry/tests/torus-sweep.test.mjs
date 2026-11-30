import { expect, it } from "vitest";
import { TorusGeometry } from "three";
import { torusGeometry } from "../src/index.js";

it.each([
  [2, -0.4, 1.3],
  [0, 1, 0],
  [3, 2, -4],
])(
  "matches r187 torus sweep %s, %s, %s in native Y-up coordinates",
  (arc, thetaStart, thetaLength) => {
    const native = torusGeometry({
      radius: 2,
      tubeRadius: 0.3,
      radialSegments: 5,
      tubularSegments: 7,
      arc,
      thetaStart,
      thetaLength,
    });
    const ref = new TorusGeometry(2, 0.3, 5, 7, arc, thetaStart, thetaLength);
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
