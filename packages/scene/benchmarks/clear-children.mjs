/** Time only clearNodeChildren. No listener, rendering, or per-child allocation in setup is timed. */
import { Group, clearNodeChildren } from "../dist/index.js";

for (const count of [10_000, 20_000, 40_000, 80_000]) {
  const children = Array.from({ length: count }, () => new Group());
  const samples = [];
  for (let trial = 0; trial < 6; trial++) {
    const root = new Group();
    for (const child of children) root.add(child);
    const start = performance.now();
    clearNodeChildren(root);
    const elapsed = performance.now() - start;
    if (root.children.length || children.some((child) => child.parent !== null))
      throw new Error("Incomplete clear");
    if (trial > 0) samples.push(elapsed);
  }
  samples.sort((a, b) => a - b);
  console.log({ count, medianMs: samples[2], samples });
}
