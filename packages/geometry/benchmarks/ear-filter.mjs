/** Time the public triangulator including ring validation and index generation. */
import assert from "node:assert/strict";
import { triangulatePolygon, triangulationWork } from "../dist/tessellation.js";

const star = Array.from({ length: 2048 }, (_, i) => {
  const radius = i % 2 ? 40000 : 100000,
    angle = (2 * Math.PI * i) / 2048;
  return {
    x: Math.round(radius * Math.cos(angle)),
    y: Math.round(radius * Math.sin(angle)),
  };
});
const comb = [
  { x: 0, y: 0 },
  { x: 1024, y: 0 },
];
for (let x = 1024; x > 0; x -= 2) {
  comb.push(
    { x, y: 3 },
    { x: x - 1, y: 3 },
    { x: x - 1, y: 1 },
    { x: x - 2, y: 1 },
  );
}
// One inward notch interrupts a long run of convex vertices.
const notch = Array.from({ length: 2049 }, (_, x) => ({
  x,
  y: x * x + (x === 1024 ? 1024 : 0),
}));
for (const ring of [star, comb, notch]) {
  const samples = [];
  for (let i = 0; i < 14; i++) {
    const start = performance.now();
    const indices = triangulatePolygon(ring);
    const elapsed = performance.now() - start;
    assert.equal(indices.length, 3 * (ring.length - 2));
    if (i >= 5) samples.push(elapsed);
  }
  samples.sort((a, b) => a - b);
  console.log({
    vertices: ring.length,
    triangulationWork,
    medianMs: samples[4],
  });
}
