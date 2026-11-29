import { expect, it } from "vitest";
import { AnimationMixer } from "@fourjs/animation";
import { parseBvh } from "@fourjs/assets";
import { SkeletonRetarget, Group, resolveWorldTransform } from "@fourjs/scene";
import { Vector3 } from "@fourjs/math";
import { instantiateBvh } from "fourJS";

it("transfers a sampled motion-capture clip onto an independently positioned, longer rig", () => {
  const capture = (length: number) =>
    instantiateBvh(
      parseBvh(`HIERARCHY ROOT Hip { OFFSET 0 0 0 CHANNELS 2 Xposition Zrotation
 JOINT Wrist { OFFSET ${length} 0 0 CHANNELS 0 End Site { OFFSET 1 0 0 } } }
 MOTION Frames: 2 Frame Time: 1 0 0 2 90`),
    );
  const source = capture(1),
    target = capture(3),
    a = new Group(),
    b = new Group();
  a.add(source.root);
  b.add(target.root);
  b.transform.position.set(10, -2, 0);
  const retarget = new SkeletonRetarget(source.skeleton, target.skeleton, {
    sourceSpace: a,
    targetSpace: b,
    translationJoint: 0,
    translationScale: 2,
  });
  new AnimationMixer(source.skeleton).play(source.clip).seek(0.5);
  retarget.update();
  const origin = new Vector3().setFromMatrixPosition(
    resolveWorldTransform(target.skeleton.bones[1]),
  );
  expect(origin.x).toBeCloseTo(12 + 3 * Math.SQRT1_2);
  expect(origin.y).toBeCloseTo(-2 + 3 * Math.SQRT1_2);
});
