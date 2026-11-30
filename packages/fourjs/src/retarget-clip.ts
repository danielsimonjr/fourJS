import {
  AnimationClip,
  AnimationMixer,
  AnimationTrack,
  quaternionAdapter,
  vector3Adapter,
  type AnimationTrackLike,
} from "@fourjs/animation";
import {
  Bone,
  Group,
  Skeleton,
  SkeletonRetarget,
  type Node,
  type RetargetOptions,
} from "@fourjs/scene";
import type { Quaternion, Vector3 } from "@fourjs/math";

/** Retarget mapping and sampling controls for an independent playable clip. */
export interface BakeRetargetOptions extends RetargetOptions {
  /** Samples per second, including a final sample exactly at the clip end. Defaults to 30. */
  readonly fps?: number;
  /** Maximum number of generated channel keys. Defaults to one million. */
  readonly maxKeys?: number;
}

function copyRig(rig: Skeleton, space?: Node) {
  const bones = new Set<Node>(rig.bones);
  const nodes = new Map<Node, Node>();
  function copyBranch(leaf: Node): Node {
    const chain: Node[] = [];
    for (
      let cursor: Node | null = leaf;
      cursor && !nodes.has(cursor);
      cursor = cursor.parent
    )
      chain.push(cursor);
    for (const original of chain.reverse()) {
      const node = bones.has(original) ? new Bone() : new Group();
      node.name = original.name;
      const t = original.transform;
      node.transform.position.copy(t.position);
      node.transform.rotation.copy(t.rotation);
      node.transform.scale.copy(t.scale);
      node.transform.pivot.copy(t.pivot);
      if (!t.matrixAutoUpdate) node.transform.setLocalMatrix(t.localMatrix);
      if (original.parent) nodes.get(original.parent)!.add(node);
      nodes.set(original, node);
    }
    return nodes.get(leaf)!;
  }
  return {
    skeleton: new Skeleton(rig.bones.map((joint) => copyBranch(joint))),
    space: space && copyBranch(space),
  };
}

/** Bakes mapped rotations and optional root displacement on private copies of the two posed rigs. */
export function bakeRetargetClip(
  source: Skeleton,
  target: Skeleton,
  clip: AnimationClip,
  options: BakeRetargetOptions = {},
): AnimationClip {
  const fps = options.fps ?? 30,
    maxKeys = options.maxKeys ?? 1_000_000;
  if (!(
    fps > 0 &&
    Number.isFinite(fps) &&
    Number.isSafeInteger(maxKeys) &&
    maxKeys > 0 &&
    clip.duration >= 0 &&
    Number.isFinite(clip.duration)
  ))
    throw new RangeError(
      "Expected a finite positive frame rate and key budget, and a finite nonnegative duration.",
    );
  const a = copyRig(source, options.sourceSpace),
    b = copyRig(target, options.targetSpace);
  const retarget = new SkeletonRetarget(a.skeleton, b.skeleton, {
    ...options,
    sourceSpace: a.space,
    targetSpace: b.space,
  });
  const indices = new Map(b.skeleton.bones.map((bone, i) => [bone, i]));
  const channels = retarget.targetJoints.map((joint) => ({
    joint,
    index: indices.get(joint)!,
    values: [] as Quaternion[],
  }));
  const steps = Math.ceil(clip.duration * fps);
  const move = options.translationJoint;
  if ((steps + 1) * (channels.length + Number(move !== undefined)) > maxKeys)
    throw new RangeError("Retarget clip exceeds the key budget.");
  const times: number[] = [],
    positions: Vector3[] = [];
  const mixer = new AnimationMixer(a.skeleton).play(clip);
  try {
    for (let frame = 0; frame <= steps; frame++) {
      const time = frame === steps ? clip.duration : frame / fps;
      if (times.at(-1) === time) continue;
      times.push(time);
      mixer.seek(time);
      retarget.update();
      for (const channel of channels) {
        const q = channel.joint.transform.rotation.clone(),
          prev = channel.values.at(-1);
        if (prev && prev.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
        channel.values.push(q);
      }
      if (move !== undefined)
        positions.push(b.skeleton.bones[move].transform.position.clone());
    }
  } finally {
    mixer.stop();
  }
  const tracks: AnimationTrackLike[] = channels.map(
    ({ index, values }) =>
      new AnimationTrack({
        path: `bones.${String(index)}.transform.rotation`,
        times,
        values,
        adapter: quaternionAdapter,
      }),
  );
  if (move !== undefined)
    tracks.push(
      new AnimationTrack({
        path: `bones.${String(move)}.transform.position`,
        times,
        values: positions,
        adapter: vector3Adapter,
      }),
    );
  return new AnimationClip({
    name: clip.name,
    duration: clip.duration,
    events: clip.events,
    tracks,
  });
}
