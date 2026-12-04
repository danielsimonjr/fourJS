import { Matrix4 } from "@fourjs/math";
import { expect, it } from "vitest";
import { wideLineGeometry } from "../src/wide-lines.js";

const options = {
  clipFromLocal: new Matrix4(),
  viewportWidth: 100,
  viewportHeight: 100,
  width: 3,
  pathUvs: true,
  cap: "butt" as const,
};

it("interpolates untransformed path distance at both depth clipping planes", () => {
  const points = [
    { x: -1.5, y: 0, z: -2 },
    { x: 1.5, y: 0, z: 2 },
  ];
  expect(Array.from(wideLineGeometry(points, options).uvs!)).toEqual([
    1.25, 1, 1.25, 0, 3.75, 1, 3.75, 1, 1.25, 0, 3.75, 0,
  ]);
  expect(
    wideLineGeometry(points, { ...options, pathUvs: false }).uvs,
  ).toBeUndefined();
});

it("excludes separating gaps from segment-pair distance while retaining clipped-away segments", () => {
  const pairs = [
    { x: 0, y: 0, z: 2 },
    { x: 2, y: 0, z: 2 },
    { x: -1, y: 0, z: 0 },
    { x: 1, y: 0, z: 0 },
  ];
  expect(
    Array.from(
      wideLineGeometry(pairs, { ...options, segments: true }).uvs!.filter(
        (_, i) => i % 2 === 0,
      ),
    ),
  ).toEqual([2, 2, 4, 4, 2, 4]);
});

it("preserves phase at bevel joins, duplicate points and explicit or implicit closure", () => {
  const a = { x: 0, y: 0, z: 0 },
    b = { x: 0.75, y: 0, z: 0 },
    c = { x: 0.75, y: 1, z: 0 };
  const closed = { ...options, closed: true, miterLimit: 1 };
  const uvs = wideLineGeometry([a, b, b, c], closed).uvs!;
  expect(wideLineGeometry([a, b, c, a], closed).uvs).toEqual(uvs);
  // Center vertices occur only on the three bevels.
  const centers = Array.from(
    uvs.filter((_, i) => i % 2 === 0 && uvs[i + 1] === 0.5),
  );
  expect(centers.sort((x, y) => x - y)).toEqual([0.75, 1.75, 3]);
  expect(uvs.at(-2)).toBe(3);
});
