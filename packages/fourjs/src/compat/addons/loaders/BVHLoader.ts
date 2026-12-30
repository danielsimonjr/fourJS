import {
  parseBvh,
  createBvhLoader,
  type AssetManager,
  type AssetLoadOptions,
  type BvhAsset,
} from "@fourjs/assets";
import type { Vector3, Quaternion } from "@fourjs/math";
import { instantiateBvh } from "../../../bvh.js";
import {
  AnimationClip,
  QuaternionKeyframeTrack,
  VectorKeyframeTrack,
} from "../../animation.js";
import { Bone, Skeleton } from "../../skeleton.js";
import { ModelLoader } from "./geometry-loader.js";

/** Joint hierarchy and clip decoded from a motion capture file. */
export interface BVH {
  skeleton: Skeleton;
  clip: AnimationClip;
}
const maximumBytes = 8 * 1024 * 1024;
const maxPoses = 262144;

function motion(
  asset: BvhAsset,
  animateBonePositions: boolean,
  animateBoneRotations: boolean,
): BVH {
  const { frameCount, frameTime, joints } = asset;
  const active =
    asset.channelCount > 0 && (animateBonePositions || animateBoneRotations);
  const frames = active ? frameCount : 1;
  if (joints.length > 2048 || joints.length * frames > maxPoses)
    throw new RangeError("BVH exceeds joint or pose limit.");
  const names = new Map<string, number>();
  for (const joint of joints) {
    if (
      joint.name.length > 4096 ||
      joint.offset.some((x) => !Number.isFinite(Math.fround(x)))
    )
      throw new RangeError("Invalid BVH joint name or offset.");
    names.set(joint.name, (names.get(joint.name) ?? 0) + 1);
  }
  const times = Float32Array.from({ length: frames }, (_, i) => i * frameTime);
  if (times.some((x, i) => !Number.isFinite(x) || (i > 0 && x <= times[i - 1])))
    throw new RangeError("BVH frame times cannot be represented in float32.");
  // Delegate rest offsets, degree conversion, channel order and hierarchy
  // depth checks to the native importer. Map its index paths onto live Bones.
  const source = instantiateBvh(asset, {
    animateBonePositions,
    animateBoneRotations,
  });
  const bones = joints.map((joint) => {
    const bone = new Bone();
    bone.name = joint.name;
    bone.position.set(...joint.offset);
    return bone;
  });
  for (const [i, joint] of joints.entries())
    if (joint.parent !== null) bones[joint.parent].add(bones[i]);
  const tracks = source.clip.tracks.map((track) => {
    const bone = bones[Number(track.path.split(".")[1])];
    // Names containing binding syntax, unsafe identifiers and duplicates must
    // target their own bone, never another object or a different property.
    const { name } = bone;
    const selector =
      names.get(name) === 1 &&
      /^[A-Za-z0-9_$-]{1,128}$/.test(name) &&
      !["prototype", "constructor", "__proto__"].includes(name)
        ? name
        : bone.uuid;
    const rotation = track.path.endsWith(".rotation");
    const width = rotation ? 4 : 3;
    const values = new Float32Array(frames * width);
    // Native static channels keep a single key. Expand them only when a
    // finite capture timeline is already required by animated channels.
    for (let i = 0; i < frames; i++) {
      const value = track.values[track.values.length === 1 ? 0 : i] as
        Vector3 | Quaternion;
      value.toArray(values, i * width);
    }
    if (!values.every(Number.isFinite))
      throw new RangeError("BVH motion exceeds the float32 range.");
    return rotation
      ? new QuaternionKeyframeTrack(selector + ".quaternion", times, values)
      : new VectorKeyframeTrack(selector + ".position", times, values);
  });
  const duration = frames > 1 ? times[frames - 1] : source.clip.duration;
  return {
    skeleton: new Skeleton(bones),
    clip: new AnimationClip(source.clip.name, duration, tracks),
  };
}

/** BVH skeleton and local tracks in authored rotation-channel order. */
export class BVHLoader extends ModelLoader<BVH> {
  animateBonePositions = true;
  animateBoneRotations = true;
  parse(text: string): BVH {
    if (text.length > maximumBytes)
      throw new RangeError("BVH exceeds input limit.");
    return motion(
      parseBvh(text),
      this.animateBonePositions,
      this.animateBoneRotations,
    );
  }
  protected override async fetchAndParse(
    url: string,
    assets: AssetManager<AbortSignal>,
    options: AssetLoadOptions,
  ) {
    const { animateBonePositions, animateBoneRotations } = this;
    return motion(
      await assets.load(url, createBvhLoader({ maximumBytes }), options),
      animateBonePositions,
      animateBoneRotations,
    );
  }
  protected discard(model: BVH) {
    model.skeleton.dispose();
  }
}
