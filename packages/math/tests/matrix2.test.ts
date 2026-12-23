import { expect, it } from "vitest";
import { Matrix2 } from "../src/index.js";

it("matches r187 row and column layouts while retaining its backing storage", () => {
  const matrix = new Matrix2(1, -2, 3, 4);
  const storage = matrix.elements;
  expect(matrix.isMatrix2).toBe(true);
  expect(Array.from(storage)).toEqual([1, 3, -2, 4]);
  let changes = 0;
  matrix.onChanged = () => {
    changes++;
  };
  const values = new Float64Array([100, 2.5, -4, 0.75, 12]);
  expect(matrix.fromArray(values, 1)).toBe(matrix);
  expect(Array.from(storage)).toEqual([2.5, -4, 0.75, 12]);
  expect(matrix.fromArray(storage)).toBe(matrix);
  expect(Array.from(storage)).toEqual([2.5, -4, 0.75, 12]);
  expect(matrix.identity()).toBe(matrix);
  expect(Array.from(storage)).toEqual([1, 0, 0, 1]);
  expect(Array.from(new Matrix2().elements)).toEqual([1, 0, 0, 1]);
  expect(matrix.elements).toBe(storage);
  expect(changes).toBe(3);
});
