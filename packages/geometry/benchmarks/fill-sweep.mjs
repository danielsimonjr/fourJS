// Run with Node or Bun after building. Only the public fill call is timed.
import assert from "node:assert/strict";
import { Path } from "../dist/path.js";
import { measureFillRingsWork } from "../dist/fill-work.js";

function circle(path, count, x, y, radius, stride = 1) {
  for (let i = 0; i < count; i++) {
    const a = (2 * Math.PI * ((i * stride) % count)) / count;
    const px = x + radius * Math.cos(a);
    const py = y + radius * Math.sin(a);
    if (i === 0) path.moveTo(px, py);
    else path.lineTo(px, py);
  }
  return path.close();
}

// Three rectangles that meet at consecutive corners. The first corner
// repeats after the second, so the split must respect pair order.
function repeatedCorners(width, depth) {
  const path = new Path().moveTo(0, 0);
  for (let x = 1; x <= width; x++) path.lineTo(x, 0);
  for (let y = 1; y <= depth; y++) path.lineTo(width, -y);
  return path
    .lineTo(width + 1, -depth)
    .lineTo(width + 1, -depth - 1)
    .lineTo(width + 2, -depth - 1)
    .lineTo(width + 2, -depth)
    .lineTo(width + 1, -depth)
    .lineTo(width + 1, 0)
    .lineTo(width, 0)
    .lineTo(width, 1)
    .lineTo(0, 1)
    .close();
}

const bowtie = new Path().moveTo(0, 0).lineTo(6, 0).lineTo(6, 4).lineTo(10, 4);
for (let i = 1; i <= 3996; i++) bowtie.lineTo(10, 4 - (2 * i) / 3996);
const circles = circle(new Path(), 1000, 0, 0, 10);
for (const [name, path, regions] of [
  ["bowtie", bowtie.close(), 2],
  ["overlap", circle(circles, 1000, 7, 1, 9), 1],
  ["dense", circle(new Path(), 200, 0, 0, 10, 97), 1],
  ["dense-large", circle(new Path(), 502, 0, 0, 10, 249), 1],
  ["repeats", repeatedCorners(1000, 1001), 3],
]) {
  const { result, work } = measureFillRingsWork(() => path.fillRings());
  assert.equal(result.length, regions);
  const samples = [];
  for (let i = 0; i < 13; i++) {
    const start = performance.now();
    const actual = path.fillRings();
    const elapsed = performance.now() - start;
    assert.deepEqual(actual, result);
    if (i >= 3) samples.push(elapsed);
  }
  samples.sort((a, b) => a - b);
  console.log({
    name,
    regions,
    vertexPairs: work.vertexPairs,
    pairChecks: work.pairChecks,
    bandEdges: work.bandEdges,
    medianMs: (samples[4] + samples[5]) / 2,
  });
}
