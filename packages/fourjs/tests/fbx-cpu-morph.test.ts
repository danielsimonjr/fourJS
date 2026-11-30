import { BufferGeometry } from "@fourjs/geometry";
import { expect, it } from "vitest";
import { fbxCpuMorph } from "../src/fbx-cpu-morph.js";

it("blends dense positions without authored normals and skips inactive targets after resetting the base", () => {
  const positions = Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0);
  const base = new BufferGeometry({ positions });
  const target = {
    id: "0",
    name: "lift",
    fullWeight: 100,
    positions: positions.map((v, i) => (i % 3 === 2 ? 2 : v)),
  };
  const weights = Float32Array.of(0.5);
  const draw = fbxCpuMorph(base, undefined, [target], weights);
  expect([...draw.geometry.positions]).toEqual([0, 0, 1, 1, 0, 1, 0, 1, 1]);
  expect(draw.geometry.normals).toBeUndefined();
  weights[0] = 0;
  draw.update();
  expect(draw.geometry.positions).toEqual(positions);
});
