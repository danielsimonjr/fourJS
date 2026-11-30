import { Matrix2 as ReferenceMatrix2 } from "three";
import { expect, it } from "vitest";
import { Matrix2 } from "../src/index.js";

it("matches r187 row and column layouts while retaining its backing storage", () => {
  const matrix = new Matrix2(1, -2, 3, 4);
  const reference = new ReferenceMatrix2(1, -2, 3, 4);
  const storage = matrix.elements;
  expect(matrix.isMatrix2).toBe(true);
  expect(Array.from(storage)).toEqual(reference.elements);
  let changes = 0;
  matrix.onChanged = () => {
    changes++;
  };
  const values = new Float64Array([100, 2.5, -4, 0.75, 12]);
  expect(matrix.fromArray(values, 1)).toBe(matrix);
  expect(Array.from(storage)).toEqual(
    reference.fromArray(Array.from(values), 1).elements,
  );
  expect(matrix.fromArray(storage)).toBe(matrix);
  expect(Array.from(storage)).toEqual(reference.elements);
  expect(matrix.identity()).toBe(matrix);
  expect(Array.from(storage)).toEqual(new ReferenceMatrix2().elements);
  expect(Array.from(new Matrix2().elements)).toEqual(
    reference.identity().elements,
  );
  expect(matrix.elements).toBe(storage);
  expect(changes).toBe(3);
});
