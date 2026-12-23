import { Vector3 } from "@fourjs/math";
import { expect, it } from "vitest";
import { BufferGeometry, orientGeometry } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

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
  const aimed = reference<{ rest: Float32Array; pose: Float32Array }>(
    `at ${x},${y},${z}`,
  );
  for (const [actual, expected] of [
    [result.positions, aimed.rest],
    [result.normals!, aimed.rest],
    [result.positions1!, aimed.pose],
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
