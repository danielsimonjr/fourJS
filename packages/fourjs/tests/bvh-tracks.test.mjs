import { expect, it } from "vitest";
import { BVHLoader } from "three/addons/loaders/BVHLoader.js";
import { AnimationMixer } from "@fourjs/animation";
import { parseBvh } from "@fourjs/assets";
import { instantiateBvh } from "../src/bvh.js";

const capture = `HIERARCHY
ROOT Hips
{
OFFSET 1 2 3
CHANNELS 3 Zrotation Xposition Yrotation
JOINT Knee
{
OFFSET 0 4 0
CHANNELS 1 Xrotation
End Site
{
OFFSET 0 1 0
}
}
}
MOTION
Frames: 2
Frame Time: 0.25
10 2 20 30
40 5 60 70`;

it("matches r187 bone track selections and final local transforms", () => {
  for (const animateBonePositions of [false, true])
    for (const animateBoneRotations of [false, true]) {
      const ref = Object.assign(new BVHLoader(), {
        animateBonePositions,
        animateBoneRotations,
      }).parse(capture);
      const { skeleton, clip } = instantiateBvh(parseBvh(capture), {
        animateBonePositions,
        animateBoneRotations,
      });
      expect(clip.tracks.length).toBe(ref.clip.tracks.length);
      const mixer = new AnimationMixer(skeleton);
      mixer.play(clip).seek(0.25);
      for (const [i, bone] of skeleton.bones.entries()) {
        const upstream = ref.skeleton.bones[i];
        const position = ref.clip.tracks.find(
          (t) => t.name === bone.name + ".position",
        );
        const rotation = ref.clip.tracks.find(
          (t) => t.name === bone.name + ".quaternion",
        );
        expect(bone.transform.position.toArray()).toEqual(
          position
            ? [...position.values.slice(-3)]
            : upstream.position.toArray(),
        );
        const quat = rotation
          ? [...rotation.values.slice(-4)]
          : upstream.quaternion.toArray();
        bone.transform.rotation
          .toArray()
          .forEach((v, index) => expect(v).toBeCloseTo(quat[index], 6));
      }
    }
});
