/** Run after building. Measure overlap checks only, excluding fixture setup. */
import { hasOverlap } from "../dist/uv-charts.js";
import assert from "node:assert/strict";

for (const [columns, rows, width, diagonal] of [
  [16, 16, 1, false],
  [1, 512, 4096, false],
  [1, 128, 4096, true],
]) {
  const uv = [],
    triangles = [];
  for (let y = 0; y <= rows; y++)
    for (let x = 0; x <= columns; x++) {
      const u = x * width;
      uv.push(diagonal ? [u - y, u + y] : [u, y]);
      if (x && y) {
        const i = uv.length - 1;
        triangles.push(
          [i - columns - 2, i - columns - 1, i],
          [i - columns - 2, i, i - 1],
        );
      }
    }
  const counts = { visits: 0, candidates: 0 };
  assert.equal(hasOverlap(uv, triangles, counts), false);
  const times = [];
  for (let i = 0; i < 9; i++) {
    const start = performance.now();
    const hit = hasOverlap(uv, triangles);
    const elapsed = performance.now() - start;
    assert.equal(hit, false);
    if (i >= 2) times.push(elapsed);
  }
  times.sort((a, b) => a - b);
  console.log({
    columns,
    rows,
    width,
    diagonal,
    ...counts,
    medianMs: times[3],
  });
}
