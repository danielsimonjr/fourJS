import { expect, it } from "vitest";
import * as THREE from "three";
import { Bone, Skeleton } from "@fourjs/scene";
import { SkeletonGuide } from "../src/skeleton-guide.js";

it("matches both r187 endpoint colors and posed positions through a shared intermediate joint", () => {
  const joints = [new Bone(), new Bone(), new Bone()];
  const refJoints = [new THREE.Bone(), new THREE.Bone(), new THREE.Bone()];
  for (const nodes of [joints, refJoints]) {
    nodes[0].add(nodes[1]);
    nodes[1].add(nodes[2]);
    nodes[1].position.set(1, 2, 3);
    nodes[2].position.set(-1, 0, 4);
  }
  const guide = new SkeletonGuide(new Skeleton(joints));
  const reference = new THREE.SkeletonHelper(refJoints[0]);
  guide.setColors();
  for (const recolor of [false, true]) {
    if (recolor) {
      guide.setColors([0.2, 0.4, 0.6], [0.3, 0.5, 0.7]);
      reference.setColors(
        new THREE.Color(0.2, 0.4, 0.6),
        new THREE.Color(0.3, 0.5, 0.7),
      );
      joints[1].position.set(0, 3, -1);
      refJoints[1].position.set(0, 3, -1);
    }
    guide.updatePose();
    refJoints[0].updateMatrixWorld(true);
    reference.updateMatrixWorld(true);
    const g = guide.geometry,
      r = reference.geometry;
    // Native line indices store parent then child, while r187 stores child then parent.
    g.indices.forEach((index, i) => {
      const refIndex = i ^ 1;
      expect(Array.from(g.colors.slice(index * 4, index * 4 + 3))).toEqual(
        Array.from(
          r.attributes.color.array.slice(refIndex * 3, refIndex * 3 + 3),
        ),
      );
      expect(Array.from(g.positions.slice(index * 3, index * 3 + 3))).toEqual(
        Array.from(
          r.attributes.position.array.slice(refIndex * 3, refIndex * 3 + 3),
        ),
      );
    });
  }
  expect(guide.material.vertexColors).toBe(true);
  expect(() => guide.setColors([Infinity, 0, 0], [0, 0, 1])).toThrow(
    RangeError,
  );
  guide.dispose();
  reference.dispose();
});
