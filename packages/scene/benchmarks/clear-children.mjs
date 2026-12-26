/** Time only clearNodeChildren. Listener registration and child allocation are outside the timer. */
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

// A listener checks the live sibling list during the operation. The
// persistent case measures the ordered fallback on every child.
for (const mode of ["once", "sparse", "persistent"]) {
  const children = Array.from({ length: 30_000 }, () => new Group());
  const samples = [];
  for (let trial = 0; trial < 6; trial++) {
    const root = new Group();
    for (const child of children) root.add(child);
    const live = root.children;
    let calls = 0;
    const observe = ({ node }) => {
      const i = mode === "sparse" ? 1000 + 5000 * calls : calls;
      calls++;
      if (
        node !== children[i] ||
        node.parent !== null ||
        live.length !== children.length - i - 1 ||
        live[0] !== children[i + 1]
      )
        throw new Error("Unexpected removal order");
    };
    if (mode === "once") root.once("childremoved", observe);
    if (mode === "persistent") root.on("childremoved", observe);
    if (mode === "sparse")
      for (let i = 1000; i < children.length; i += 5000)
        children[i].once("removed", observe);
    const start = performance.now();
    clearNodeChildren(root);
    const elapsed = performance.now() - start;
    if (
      calls !== { once: 1, sparse: 6, persistent: children.length }[mode] ||
      live.length
    )
      throw new Error("Incomplete removal notifications");
    if (trial > 0) samples.push(elapsed);
  }
  samples.sort((a, b) => a - b);
  console.log({ mode, count: children.length, medianMs: samples[2], samples });
}
