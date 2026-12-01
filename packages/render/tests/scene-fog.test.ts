import { Matrix4 } from "@fourjs/math";
import { Group } from "@fourjs/scene";
import { expect, it } from "vitest";
import {
  getSceneFog,
  packViewFog,
  setSceneFog,
  type SceneFog,
} from "../src/index.js";

it("validates and clears the fog of a single render root", () => {
  const node = new Group();
  const linear = {
    kind: "linear",
    near: 1,
    far: 5,
    color: [1, 0.5, 0],
  } as const;
  expect(getSceneFog(node)).toBeUndefined();
  setSceneFog(node, linear);
  expect(getSceneFog(node)).toBe(linear);
  for (const bad of [
    { ...linear, near: -1 },
    { ...linear, near: NaN },
    { ...linear, far: Infinity },
    { ...linear, far: 1 },
    { ...linear, color: [2, 0, 0] },
    { kind: "exp2", color: [1, 1, 1], density: -1 },
    { kind: "exp2", color: [1, 1, 1], density: NaN },
  ] as SceneFog[])
    expect(() => setSceneFog(node, bad)).toThrow(RangeError);
  for (const invalid of [
    { ...linear, color: [1] },
    { ...linear, color: Array(3) },
    { ...linear, color: [0, 1, 0, 1] },
    { kind: "other", density: 1, color: [0, 1, 0] },
  ]) {
    expect(() => setSceneFog(node, invalid as unknown as SceneFog)).toThrow(
      RangeError,
    );
    expect(getSceneFog(node)).toBe(linear);
  }
  const data = new Float32Array(4);
  const projection = new Matrix4();
  packViewFog(data, linear, projection);
  expect([...data]).toEqual([4095 + 2048 * 4096, 4096, -0.25, -0.25]);
  const exp = { kind: "exp2", density: 0.5, color: [0, 0, 1] } as const;
  setSceneFog(node, exp);
  packViewFog(data, getSceneFog(node), projection);
  expect([...data]).toEqual([0, 12287, -0.5, 0]);
  setSceneFog(node, null);
  packViewFog(data, getSceneFog(node), projection);
  expect([...data]).toEqual([0, 0, 0, 0]);
});
