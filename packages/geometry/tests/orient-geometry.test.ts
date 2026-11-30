import {
  BufferAttribute,
  BufferGeometry as ThreeGeometry,
  Vector3 as ThreeVector,
} from "three";
import { Vector3 } from "@fourjs/math";
import { expect, it } from "vitest";
import { BufferGeometry, orientGeometry } from "../src/index.js";

it.each([
  [3, -4, 5],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 0],
])("aims geometry like r187 at (%s,%s,%s)", (x, y, z) => {
  const positions = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  const pose = positions.map((value) => 2 * value);
  const source = new BufferGeometry({
    positions: positions.slice(),
    normals: positions.slice(),
    positions1: pose.slice(),
  });
  source.addGroup(0, 3, 2);
  source.setDrawRange(0, 3);
  const result = orientGeometry(source, new Vector3(x, y, z));
  function aim(stream: Float32Array) {
    const ref = new ThreeGeometry().setAttribute(
      "position",
      new BufferAttribute(stream.slice(), 3),
    );
    return ref.lookAt(new ThreeVector(x, y, z)).getAttribute("position").array;
  }
  for (const [actual, expected] of [
    [result.positions, aim(positions)],
    [result.normals!, aim(positions)],
    [result.positions1!, aim(pose)],
  ] as const) {
    expected.forEach((value, i) => expect(actual[i]).toBeCloseTo(value, 6));
  }
  expect(result.groups).toEqual(source.groups);
  expect(result.drawRange).toEqual(source.drawRange);
  expect(source.positions).toEqual(positions);
});

it("uses the supplied up vector to determine roll", () => {
  const mesh = new BufferGeometry({
    positions: new Float32Array([0, 1, 0]),
    mode: "points",
  });
  expect([
    ...orientGeometry(mesh, new Vector3(0, 0, 1), new Vector3(1, 0, 0))
      .positions,
  ]).toEqual([1, 0, 0]);
});
