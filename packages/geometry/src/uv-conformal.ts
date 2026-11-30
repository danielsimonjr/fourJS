/*!
 * Chart parameterization adapted from the Three.js r187 unwrapUVs addon.
 * The MIT License
 *
 * Copyright © 2010-2026 three.js authors
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
 * THE SOFTWARE.
 */
import { Vector3 } from "@fourjs/math";
/** Measures a triangle in a local basis aligned with its first edge. */
export function triangleFrame(positions: Vector3[], triangle: number[]) {
  const [a, b, c] = triangle.map((i) => positions[i]);
  const ab = new Vector3().subVectors(b, a),
    ac = new Vector3().subVectors(c, a);
  const length = ab.length(),
    cross = new Vector3().crossVectors(ab, ac).length();
  return { length, x: ac.dot(ab) / length, y: cross / length, cross };
}

// Least squares conformal maps, solved with Jacobi-preconditioned conjugate gradients.
// Two pinned vertices remove the similarity null modes. Returns null on failure.
/** Computes a least-squares conformal map with two pinned vertices. */
export function solveLSCM(
  positions: Vector3[],
  triangles: number[][],
  initial: number[][],
): number[][] | null {
  let pinA = 0,
    pinB = 0,
    distance = 0;
  for (let i = 1; i < initial.length; i++) {
    if (initial[i][0] < initial[pinA][0]) pinA = i;
  }

  for (let i = 0; i < initial.length; i++) {
    const d =
      (initial[i][0] - initial[pinA][0]) ** 2 +
      (initial[i][1] - initial[pinA][1]) ** 2;
    if (d > distance) {
      distance = d;
      pinB = i;
    }
  }

  if (distance === 0) return null;
  const n = positions.length * 2,
    fixed = new Uint8Array(n);
  for (const pin of [pinA, pinB]) {
    fixed[pin * 2] = 1;
    fixed[pin * 2 + 1] = 1;
  }

  const rows: { indices: number[]; values: number[] }[] = [];
  for (const tri of triangles) {
    const { length, x, y } = triangleFrame(positions, tri);
    if (!(y > 0 && length > 0)) return null;
    const weight = Math.sqrt(length * y * 0.5);
    const gx = [-1 / length, 1 / length, 0],
      gy = [(x - length) / (length * y), -x / (length * y), 1 / y];
    const indices = tri.flatMap((i) => [i * 2, i * 2 + 1]);
    rows.push({
      indices,
      values: gx.flatMap((value, i) => [value * weight, -gy[i] * weight]),
    });
    rows.push({
      indices,
      values: gy.flatMap((value, i) => [value * weight, gx[i] * weight]),
    });
  }

  const diagonal = new Float64Array(n),
    rhs = new Float64Array(n);
  for (const row of rows) {
    let offset = 0;
    for (let j = 0; j < 6; j++) {
      const i = row.indices[j];
      if (fixed[i]) offset += row.values[j] * initial[i >> 1][i % 2];
    }

    for (let j = 0; j < 6; j++) {
      const i = row.indices[j];
      if (!fixed[i]) {
        diagonal[i] += row.values[j] ** 2;
        rhs[i] -= row.values[j] * offset;
      }
    }
  }

  function multiply(input: Float64Array, output: Float64Array) {
    output.fill(0);
    for (const row of rows) {
      let sum = 0;
      for (let j = 0; j < 6; j++)
        if (!fixed[row.indices[j]])
          sum += row.values[j] * input[row.indices[j]];
      for (let j = 0; j < 6; j++)
        if (!fixed[row.indices[j]])
          output[row.indices[j]] += row.values[j] * sum;
    }
  }

  const solution = new Float64Array(n),
    residual = new Float64Array(n),
    direction = new Float64Array(n),
    product = new Float64Array(n);
  for (let i = 0; i < n; i++)
    if (!fixed[i]) solution[i] = initial[i >> 1][i % 2];
  multiply(solution, product);
  let rz = 0;
  for (let i = 0; i < n; i++) {
    residual[i] = rhs[i] - product[i];
    direction[i] = diagonal[i] > 0 ? residual[i] / diagonal[i] : 0;
    rz += residual[i] * direction[i];
  }

  const tolerance = rz * 1e-12;
  for (
    let iteration = 0;
    iteration < Math.min(n, 300) && rz > tolerance && rz > 1e-24;
    iteration++
  ) {
    multiply(direction, product);
    let denominator = 0;
    for (let i = 0; i < n; i++) denominator += direction[i] * product[i];
    if (!(denominator > 0)) return null;
    const alpha = rz / denominator;
    let next = 0;
    for (let i = 0; i < n; i++) {
      solution[i] += alpha * direction[i];
      residual[i] -= alpha * product[i];
      if (diagonal[i] > 0) next += residual[i] ** 2 / diagonal[i];
    }

    const beta = next / rz;
    for (let i = 0; i < n; i++)
      direction[i] =
        (diagonal[i] > 0 ? residual[i] / diagonal[i] : 0) + beta * direction[i];
    rz = next;
  }

  return initial.map((p, i) =>
    fixed[i * 2] ? p.slice() : [solution[i * 2], solution[i * 2 + 1]],
  );
}
