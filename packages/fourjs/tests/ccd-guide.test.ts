import { Group } from "@fourjs/scene";
import { Mesh } from "@fourjs/render";
import { expect, it } from "vitest";
import { CCDGuide } from "../src/ccd-guide.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("tracks r187 CCD helper markers and line coordinates through pose and parent changes", () => {
  const r187 = recording.inOrder("CCD helper pose and parent changes");
  const parent = new Group(),
    nodes = Array.from({ length: 4 }, () => new Group());
  parent.add(nodes[0], nodes[3]);
  nodes[0].add(nodes[1]);
  nodes[1].add(nodes[2]);
  const guide = new CCDGuide(nodes[3], nodes[2], [nodes[1], nodes[0]]);
  parent.add(guide);
  const line = guide.children[4] as Mesh;
  for (const step of [0, 1, 2]) {
    parent.position.set(step, 2, -1);
    for (let i = 0; i < 4; i++) {
      nodes[i].position.set(i, step - i, 1);
    }
    guide.updatePose();
    for (let i = 0; i < 4; i++)
      expect(guide.children[i].position.toArray()).toEqual(r187("marker"));
    expect([...line.geometry.positions]).toEqual(r187("line"));
  }
  guide.transform.scale.set(0, 1, 1);
  expect(() => guide.updatePose()).toThrow(/invertible/);
  guide.dispose();
  expect(guide.children).toHaveLength(0);
  expect(line.geometry.disposed).toBe(true);
});

it("displays the target and effector alone when all links are omitted", () => {
  const guide = new CCDGuide(new Group(), new Group(), []);
  expect(guide.children).toHaveLength(3);
  guide.dispose();
});
