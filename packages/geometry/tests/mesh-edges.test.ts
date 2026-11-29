import { expect, it } from "vitest";
import {
  BufferGeometry,
  boxGeometry,
  edgesGeometry,
  wireframeGeometry,
} from "../src/index.js";

it("welds duplicated cube corners and distinguishes creases from face diagonals", () => {
  const cube = boxGeometry();
  const wire = wireframeGeometry(cube);
  expect(wire.mode).toBe("lines");
  expect(wire.vertexCount).toBe(36);
  expect(edgesGeometry(cube).vertexCount).toBe(24);
  expect(edgesGeometry(cube, Math.PI).vertexCount).toBe(0);
  expect(() => edgesGeometry(cube, Infinity)).toThrow(RangeError);
  expect(() => edgesGeometry(wire)).toThrow(RangeError);
});

it("preserves the boundary of an unindexed patch and skips degenerate faces", () => {
  const patch = new BufferGeometry({
    positions: new Float32Array([
      0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0,
      0, 0,
    ]),
  });
  expect(wireframeGeometry(patch).vertexCount).toBe(10);
  expect(edgesGeometry(patch).vertexCount).toBe(8);
});
