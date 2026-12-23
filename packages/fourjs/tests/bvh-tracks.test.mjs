import { expect, it } from "vitest";
import { AnimationMixer } from "@fourjs/animation";
import { parseBvh } from "@fourjs/assets";
import { instantiateBvh } from "../src/bvh.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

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
  const r187 = recording.inOrder("bone tracks");
  for (const animateBonePositions of [false, true])
    for (const animateBoneRotations of [false, true]) {
      const { skeleton, clip } = instantiateBvh(parseBvh(capture), {
        animateBonePositions,
        animateBoneRotations,
      });
      expect(clip.tracks.length).toBe(r187("tracks"));
      const mixer = new AnimationMixer(skeleton);
      mixer.play(clip).seek(0.25);
      for (const [i, bone] of skeleton.bones.entries()) {
        const { position, quat } = r187("bone");
        expect(bone.transform.position.toArray()).toEqual(position);
        bone.transform.rotation
          .toArray()
          .forEach((v, index) => expect(v).toBeCloseTo(quat[index], 6));
      }
    }
});
