import { expect, it } from "vitest";
import {
  AnimationClip,
  AnimationTrack,
  vector3Adapter,
} from "@fourjs/animation";
import { Vector3 } from "@fourjs/math";
import { Group, resolveWorldTransform } from "@fourjs/scene";
import { createAnimationPathGuide } from "../src/animation-path-guide.js";
it("samples a Hermite path in clip time and places markers at authored times", () => {
  const zero = new Vector3(),
    track = new AnimationTrack({
      path: "nodes.3.transform.position",
      adapter: vector3Adapter,
      times: [0, 2],
      values: [zero, new Vector3(4, 0, 0)],
      interpolation: "hermite",
      inTangents: [zero, new Vector3(0, -4, 0)],
      outTangents: [new Vector3(0, 4, 0), zero],
    });
  const clip = new AnimationClip({
      name: "arch",
      tracks: [track],
      duration: 4,
    }),
    guide = createAnimationPathGuide(clip, track.path, { divisions: 4 });
  expect([...guide.line.geometry.positions]).toEqual([
    0, 0, 0, 2, 2, 0, 4, 0, 0, 4, 0, 0, 4, 0, 0,
  ]);
  expect([...guide.line.geometry.indices!]).toEqual([0, 1, 1, 2, 2, 3, 3, 4]);
  expect([...guide.markers!.geometry.positions]).toEqual([0, 0, 0, 4, 0, 0]);
  const parent = new Group();
  parent.position.set(7, 0, 0);
  parent.add(guide.scene);
  expect(resolveWorldTransform(guide.line).elements[12]).toBe(7);
  guide.dispose();
  expect(guide.scene.parent).toBeNull();
  expect(guide.line.geometry.disposed).toBe(true);
  const hidden = createAnimationPathGuide(clip, track.path, {
    showMarkers: false,
  });
  expect(hidden.markers).toBeUndefined();
  hidden.dispose();
  expect(() => createAnimationPathGuide(clip, "missing")).toThrow(/track/);
  expect(() =>
    createAnimationPathGuide(clip, track.path, { divisions: 0 }),
  ).toThrow();
});
