import { expect, it } from "vitest";
import { CircleGeometry } from "three";
import { circleSectorGeometry2D } from "../src/index.js";

it.each([2, -1, 0, 2 * Math.PI, -2 * Math.PI])(
  "matches the r187 circle fan for sweep %s",
  (sweep) => {
    const mesh = circleSectorGeometry2D({
      radius: 2,
      segments: 7,
      thetaStart: 0.3,
      thetaLength: sweep,
    });
    const ref = new CircleGeometry(2, 7, 0.3, sweep);
    // Each upstream triangle puts its center last, while native indices put it first.
    for (let i = 0; i < mesh.indices.length; i++) {
      const native = mesh.indices[i];
      const expected = ref.index.array[i - (i % 3) + (((i % 3) + 2) % 3)];
      for (let axis = 0; axis < 3; axis++)
        expect(mesh.positions[3 * native + axis]).toBeCloseTo(
          ref.attributes.position.array[3 * expected + axis],
          6,
        );
      for (let axis = 0; axis < 2; axis++)
        expect(mesh.uvs[2 * native + axis]).toBeCloseTo(
          ref.attributes.uv.array[2 * expected + axis],
          6,
        );
    }
    mesh.dispose();
    ref.dispose();
  },
);

it("rejects nonfinite angles before constructing the circle", () => {
  expect(() => circleSectorGeometry2D({ thetaStart: NaN })).toThrow(RangeError);
  expect(() => circleSectorGeometry2D({ thetaLength: Infinity })).toThrow(
    RangeError,
  );
});

it("recreates an open sector from authored parameters and copies its independent buffers", () => {
  const params = {
    radius: 4,
    segments: 8,
    thetaStart: 0.4,
    thetaLength: -Math.PI,
  };
  const original = CircleGeometry.fromJSON(params);
  const reference = new CircleGeometry();
  reference.copy(original);
  const native = circleSectorGeometry2D(params);
  const copy = native.clone();
  original.attributes.position.array.fill(0);
  native.positions.fill(0);
  expect(copy.positions).toEqual(reference.attributes.position.array);
  expect(copy.uvs).toEqual(reference.attributes.uv.array);
  expect(copy.positions[3]).toBeCloseTo(
    params.radius * Math.cos(params.thetaStart),
    6,
  );
  for (const geometry of [original, reference, native, copy])
    geometry.dispose();
});
