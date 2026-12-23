import {
  AnimationClip,
  AnimationTrack,
  quaternionAdapter,
  vector3Adapter,
  type AnimationTrackLike,
} from "@fourjs/animation";
import type { BvhAsset } from "@fourjs/assets";
import { Matrix4, Quaternion, Vector3 } from "@fourjs/math";
import { Bone, Skeleton } from "@fourjs/scene";
import { MAXIMUM_HIERARCHY_DEPTH } from "./hierarchy-limit.js";

/** Independent native rig. Play the clip on an AnimationMixer targeting the skeleton. */
export interface BvhInstance {
  readonly root: Bone;
  readonly skeleton: Skeleton;
  readonly clip: AnimationClip;
}

/** Builds BVH joints in file order and binds their channels by index, including duplicate joint names. */
export function instantiateBvh(
  asset: BvhAsset,
  {
    animateBonePositions = true,
    animateBoneRotations = true,
  }: {
    /** Emit local translation tracks, including the authored rest offsets. */
    readonly animateBonePositions?: boolean;
    /** Emit local quaternion tracks composed in the BVH channel order. */
    readonly animateBoneRotations?: boolean;
  } = {},
): BvhInstance {
  // Joints are listed parents first, so one pass measures every chain.
  const depths = new Uint32Array(asset.joints.length);
  for (const [index, joint] of asset.joints.entries()) {
    depths[index] = joint.parent === null ? 1 : depths[joint.parent] + 1;
    if (depths[index] > MAXIMUM_HIERARCHY_DEPTH)
      throw new RangeError(
        "BVH joint hierarchy is deeper than " +
          MAXIMUM_HIERARCHY_DEPTH +
          " levels.",
      );
  }
  const bones: Bone[] = [];
  const restPositions: Vector3[] = [];
  const inverses = new Float32Array(asset.joints.length * 16);
  const inverse = new Matrix4();
  const tracks: AnimationTrackLike[] = [];
  const times = Array.from(
    {
      length:
        asset.channelCount && (animateBonePositions || animateBoneRotations)
          ? asset.frameCount
          : 1,
    },
    (_, i) => i * asset.frameTime,
  );
  const axes = {
    X: new Vector3(1, 0, 0),
    Y: new Vector3(0, 1, 0),
    Z: new Vector3(0, 0, 1),
  };
  const turn = new Quaternion();
  for (const [index, joint] of asset.joints.entries()) {
    const bone = new Bone();
    bone.name = joint.name;
    bone.transform.position.set(...joint.offset);
    const rest = new Vector3(...joint.offset);
    if (joint.parent !== null) {
      bones[joint.parent].add(bone);
      rest.add(restPositions[joint.parent]);
    }
    bones.push(bone);
    restPositions.push(rest);
    inverses.set(
      inverse.makeTranslation(-rest.x, -rest.y, -rest.z).elements,
      index * 16,
    );
    if (joint.endSite || (!animateBonePositions && !animateBoneRotations))
      continue;
    const animatedPosition =
      animateBonePositions &&
      joint.channels.some((c) => c.endsWith("position"));
    const animatedRotation =
      animateBoneRotations &&
      joint.channels.some((c) => c.endsWith("rotation"));
    const positions: Vector3[] = [];
    const rotations: Quaternion[] = [];
    for (
      let i = 0;
      i < (animatedPosition || animatedRotation ? times.length : 1);
      i++
    ) {
      const position =
        animateBonePositions && (animatedPosition || !i)
          ? new Vector3(...joint.offset)
          : undefined;
      const rotation =
        animateBoneRotations && (animatedRotation || !i)
          ? new Quaternion()
          : undefined;
      for (let c = 0; c < joint.channels.length; c++) {
        const channel = joint.channels[c];
        const axis = channel[0] as keyof typeof axes;
        const value =
          asset.samples[i * asset.channelCount + joint.channelOffset + c];
        if (channel.endsWith("rotation"))
          rotation?.multiply(
            turn.setFromAxisAngle(axes[axis], value * (Math.PI / 180)),
          );
        else if (position)
          position[axis.toLowerCase() as "x" | "y" | "z"] += value;
      }
      if (position) positions.push(position);
      if (rotation) rotations.push(rotation);
    }
    const path = `bones.${String(index)}.transform.`;
    if (animateBonePositions)
      tracks.push(
        new AnimationTrack({
          path: path + "position",
          times: animatedPosition ? times : [0],
          values: positions,
          adapter: vector3Adapter,
        }),
      );
    if (animateBoneRotations)
      tracks.push(
        new AnimationTrack({
          path: path + "rotation",
          times: animatedRotation ? times : [0],
          values: rotations,
          adapter: quaternionAdapter,
        }),
      );
  }
  return {
    root: bones[0],
    skeleton: new Skeleton(bones, inverses),
    clip: new AnimationClip({
      name: "animation",
      duration: (asset.frameCount - 1) * asset.frameTime,
      tracks,
    }),
  };
}
