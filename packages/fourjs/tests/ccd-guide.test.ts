import { Group } from "@fourjs/scene";
import { Mesh } from "@fourjs/render";
import { Bone, Line, Skeleton, SkinnedMesh } from "three";
import { CCDIKSolver } from "three/addons/animation/CCDIKSolver.js";
import { expect, it } from "vitest";
import { CCDGuide } from "../src/ccd-guide.js";

it("tracks r187 CCD helper markers and line coordinates through pose and parent changes", () => {
  const mesh = new SkinnedMesh(),
    bones = Array.from({ length: 4 }, () => new Bone());
  mesh.add(bones[0], bones[3]);
  bones[0].add(bones[1]);
  bones[1].add(bones[2]);
  mesh.bind(new Skeleton(bones));
  const ref = new CCDIKSolver(mesh, [
    { target: 3, effector: 2, links: [{ index: 1 }, { index: 0 }] },
  ]).createHelper();
  const parent = new Group(),
    nodes = bones.map(() => new Group());
  parent.add(nodes[0], nodes[3]);
  nodes[0].add(nodes[1]);
  nodes[1].add(nodes[2]);
  const guide = new CCDGuide(nodes[3], nodes[2], [nodes[1], nodes[0]]);
  parent.add(guide);
  const line = guide.children[4] as Mesh;
  for (const step of [0, 1, 2]) {
    mesh.position.set(step, 2, -1);
    parent.position.set(step, 2, -1);
    for (let i = 0; i < 4; i++) {
      bones[i].position.set(i, step - i, 1);
      nodes[i].position.set(i, step - i, 1);
    }
    mesh.updateMatrixWorld(true);
    ref.updateMatrixWorld(true);
    guide.updatePose();
    for (let i = 0; i < 4; i++)
      expect(guide.children[i].position.toArray()).toEqual(
        ref.children[i].position.toArray(),
      );
    expect([...line.geometry.positions]).toEqual(
      Array.from(
        (ref.children[4] as Line).geometry.getAttribute("position").array,
      ),
    );
  }
  guide.transform.scale.set(0, 1, 1);
  expect(() => guide.updatePose()).toThrow(/invertible/);
  guide.dispose();
  ref.dispose();
  expect(guide.children).toHaveLength(0);
  expect(line.geometry.disposed).toBe(true);
});

it("displays the target and effector alone when all links are omitted", () => {
  const guide = new CCDGuide(new Group(), new Group(), []);
  expect(guide.children).toHaveLength(3);
  guide.dispose();
});
