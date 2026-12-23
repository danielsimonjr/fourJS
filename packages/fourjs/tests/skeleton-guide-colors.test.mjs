import { expect, it } from "vitest";
import { Bone, Skeleton } from "@fourjs/scene";
import { SkeletonGuide } from "../src/skeleton-guide.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

/** World positions and colors of an r187 SkeletonHelper on the same joint chain. */
function helperLines(recolor) {
  return reference(recolor ? "recolored" : "defaults");
}

it("matches both r187 endpoint colors and posed positions through a shared intermediate joint", () => {
  const joints = [new Bone(), new Bone(), new Bone()];
  joints[0].add(joints[1]);
  joints[1].add(joints[2]);
  joints[1].position.set(1, 2, 3);
  joints[2].position.set(-1, 0, 4);
  const guide = new SkeletonGuide(new Skeleton(joints));
  guide.setColors();
  for (const recolor of [false, true]) {
    if (recolor) {
      guide.setColors([0.2, 0.4, 0.6], [0.3, 0.5, 0.7]);
      joints[1].position.set(0, 3, -1);
    }
    guide.updatePose();
    const g = guide.geometry,
      r = helperLines(recolor);
    // Native line indices store parent then child, while r187 stores child then parent.
    g.indices.forEach((index, i) => {
      const refIndex = i ^ 1;
      expect(Array.from(g.colors.slice(index * 4, index * 4 + 3))).toEqual(
        Array.from(r.colors.slice(refIndex * 3, refIndex * 3 + 3)),
      );
      expect(Array.from(g.positions.slice(index * 3, index * 3 + 3))).toEqual(
        Array.from(r.positions.slice(refIndex * 3, refIndex * 3 + 3)),
      );
    });
  }
  expect(guide.material.vertexColors).toBe(true);
  expect(() => guide.setColors([Infinity, 0, 0], [0, 0, 1])).toThrow(
    RangeError,
  );
  guide.dispose();
});
