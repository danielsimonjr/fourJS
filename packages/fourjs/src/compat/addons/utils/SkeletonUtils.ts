import {
  AnimationClip,
  AnimationMixer,
  LoopOnce,
  QuaternionKeyframeTrack,
  VectorKeyframeTrack,
  type KeyframeTrack,
} from "../../animation.js";
import { Matrix4, Quaternion, Vector3 } from "../../math.js";
import type { Object3D } from "../../object3d.js";
import { Bone, Skeleton, SkinnedMesh } from "../../skinning.js";

/** Options for {@link retarget} and {@link retargetClip}. */
export interface SkeletonRetargetOptions {
  /** Whether to copy hip position deltas. Defaults to `false`. */
  preserveHipPosition?: boolean;
  /** Subtract the first frame hip position when retargeting a clip. */
  useFirstFramePosition?: boolean;
  /** Hip bone name on the target skeleton. Defaults to `"hip"`. */
  hip?: string;
  /** Per-axis multiplier for transferred hip translation. */
  hipInfluence?: Vector3;
  /** Uniform scale applied to transferred hip translation. Defaults to `1`. */
  scale?: number;
  /** Target-bone-name to source-bone-name mapping overrides. */
  names?: Record<string, string>;
  /** Sampling rate in frames per second for {@link retargetClip}. Defaults to `30`. */
  fps?: number;
  /** Return relative position deltas rather than absolute local positions. */
  getBoneName?: (bone: Bone) => string;
}

function parallelTraverse(
  a: Object3D,
  b: Object3D,
  callback: (a: Object3D, b: Object3D) => void,
): void {
  callback(a, b);
  for (let i = 0; i < a.children.length; i++) {
    parallelTraverse(a.children[i], b.children[i], callback);
  }
}

/**
 * Clones an object hierarchy and rebinds every cloned {@link SkinnedMesh} to its
 * corresponding cloned {@link Bone}s and independent {@link Skeleton}.
 */
export function clone<T extends Object3D>(source: T): T {
  const sourceLookup = new Map<Object3D, Object3D>();
  const cloneLookup = new Map<Object3D, Object3D>();
  const cloned = source.clone();

  parallelTraverse(source, cloned, (sourceNode, clonedNode) => {
    sourceLookup.set(clonedNode, sourceNode);
    cloneLookup.set(sourceNode, clonedNode);
  });

  cloned.traverse((node) => {
    if (!(node instanceof SkinnedMesh)) return;
    const sourceMesh = sourceLookup.get(node);
    if (!(sourceMesh instanceof SkinnedMesh) || !sourceMesh.skeleton) return;
    const sourceBones = sourceMesh.skeleton.bones;
    const clonedBones = sourceBones.map(
      (bone) => (cloneLookup.get(bone) ?? bone) as Bone,
    );
    const clonedInverses = sourceMesh.skeleton.boneInverses.map((m) =>
      m.clone(),
    );
    const skeleton = new Skeleton(clonedBones, clonedInverses);
    node.bindMode = sourceMesh.bindMode;
    node.bind(skeleton, sourceMesh.bindMatrix.clone());
  });

  return cloned;
}

function findSkeleton(root: Object3D): Skeleton | null {
  if (root instanceof SkinnedMesh && root.skeleton) return root.skeleton;
  let found: Skeleton | null = null;
  root.traverse((obj) => {
    if (!found && obj instanceof SkinnedMesh && obj.skeleton) {
      found = obj.skeleton;
    }
  });
  return found;
}

function collectBones(root: Object3D): Bone[] {
  const skel = findSkeleton(root);
  if (skel) return skel.bones.slice();
  const bones: Bone[] = [];
  root.traverse((obj) => {
    if (obj instanceof Bone) bones.push(obj);
  });
  return bones;
}

function bindWorldMatrix(
  skeleton: Skeleton | null,
  bone: Bone,
  index: number,
  out: Matrix4,
): Matrix4 {
  const inv = skeleton?.boneInverses[index];
  if (inv) {
    out.copy(inv).invert();
    return out;
  }
  bone.updateWorldMatrix(true, false);
  return out.copy(bone.matrixWorld);
}

/**
 * Transfers the current skeletal pose from `source` onto `target` using their
 * bind-pose inverse matrices so different rest orientations and bone proportions
 * align cleanly.
 */
export function retarget(
  target: Object3D,
  source: Object3D,
  options: SkeletonRetargetOptions = {},
): void {
  const targetSkel = findSkeleton(target);
  const sourceSkel = findSkeleton(source);
  const targetBones = collectBones(target);
  const sourceBones = collectBones(source);

  const names = options.names ?? {};
  const hipName = options.hip ?? "hip";
  const hipInfluence = options.hipInfluence ?? new Vector3(1, 1, 1);
  const scale = options.scale ?? 1;
  const preserveHipPosition = options.preserveHipPosition ?? false;

  const sourceByName = new Map<string, { bone: Bone; index: number }>();
  sourceBones.forEach((bone, index) => {
    if (bone.name) sourceByName.set(bone.name, { bone, index });
  });

  source.updateMatrixWorld(true);
  target.updateMatrixWorld(true);

  const srcBindMat = new Matrix4();
  const dstBindMat = new Matrix4();
  const parentInvMat = new Matrix4();
  const srcBindPos = new Vector3();
  const srcBindQuat = new Quaternion();
  const srcBindScale = new Vector3();
  const dstBindPos = new Vector3();
  const dstBindQuat = new Quaternion();
  const dstBindScale = new Vector3();
  const srcLivePos = new Vector3();
  const srcLiveQuat = new Quaternion();
  const srcLiveScale = new Vector3();
  const parentWorldPos = new Vector3();
  const parentWorldQuat = new Quaternion();
  const parentWorldScale = new Vector3();
  const deltaWorldQuat = new Quaternion();
  const desiredWorldQuat = new Quaternion();
  const hipDelta = new Vector3();
  const desiredHipWorld = new Vector3();

  for (let i = 0; i < targetBones.length; i++) {
    const dstBone = targetBones[i];
    const srcName = names[dstBone.name] ?? dstBone.name;
    const matched = sourceByName.get(srcName);
    if (!matched) continue;

    bindWorldMatrix(sourceSkel, matched.bone, matched.index, srcBindMat);
    bindWorldMatrix(targetSkel, dstBone, i, dstBindMat);
    srcBindMat.decompose(srcBindPos, srcBindQuat, srcBindScale);
    dstBindMat.decompose(dstBindPos, dstBindQuat, dstBindScale);
    matched.bone.matrixWorld.decompose(srcLivePos, srcLiveQuat, srcLiveScale);

    deltaWorldQuat.copy(srcLiveQuat).multiply(srcBindQuat.clone().invert());
    desiredWorldQuat.copy(deltaWorldQuat).multiply(dstBindQuat).normalize();

    if (dstBone.parent) {
      dstBone.parent.updateWorldMatrix(true, false);
      dstBone.parent.matrixWorld.decompose(
        parentWorldPos,
        parentWorldQuat,
        parentWorldScale,
      );
      dstBone.quaternion
        .copy(parentWorldQuat)
        .invert()
        .multiply(desiredWorldQuat)
        .normalize();
    } else {
      dstBone.quaternion.copy(desiredWorldQuat);
    }

    if (preserveHipPosition && dstBone.name === hipName) {
      hipDelta
        .copy(srcLivePos)
        .sub(srcBindPos)
        .multiply(hipInfluence)
        .multiplyScalar(scale);
      desiredHipWorld.copy(dstBindPos).add(hipDelta);
      if (dstBone.parent) {
        parentInvMat.copy(dstBone.parent.matrixWorld).invert();
        dstBone.position.copy(desiredHipWorld).applyMatrix4(parentInvMat);
      } else {
        dstBone.position.copy(desiredHipWorld);
      }
    }

    dstBone.updateMatrixWorld(true);
  }
}

/**
 * Samples `clip` on a cloned copy of `source` and bakes the retargeted bone
 * tracks onto `target` at `options.fps` (default 30).
 */
export function retargetClip(
  target: Object3D,
  source: Object3D,
  clip: AnimationClip,
  options: SkeletonRetargetOptions = {},
): AnimationClip {
  const fps = options.fps ?? 30;
  if (!Number.isFinite(fps) || fps <= 0)
    throw new RangeError("retargetClip fps must be a positive finite number.");

  const hipName = options.hip ?? "hip";
  const preserveHipPosition = options.preserveHipPosition ?? true;
  const sourceClone = clone(source);
  const targetClone = clone(target);
  const targetBones = collectBones(targetClone);
  const names = options.names ?? {};
  const sourceBoneNames = new Set(collectBones(sourceClone).map((b) => b.name));
  const mappedBones = targetBones.filter((b) =>
    sourceBoneNames.has(names[b.name] ?? b.name),
  );

  const mixer = new AnimationMixer(sourceClone);
  const action = mixer.clipAction(clip);
  action.setLoop(LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();

  const duration = Math.max(0, clip.duration);
  const steps = Math.max(1, Math.ceil(duration * fps));
  const times: number[] = [];
  const quatValues = new Map<Bone, number[]>();
  const posValues = new Map<Bone, number[]>();
  const prevQuat = new Map<Bone, Quaternion>();

  for (const bone of mappedBones) {
    quatValues.set(bone, []);
    if (preserveHipPosition && bone.name === hipName) posValues.set(bone, []);
  }

  let firstHipPos: Vector3 | null = null;
  for (let step = 0; step <= steps; step++) {
    const time = step === steps ? duration : (step / steps) * duration;
    times.push(time);
    mixer.setTime(time);
    retarget(targetClone, sourceClone, {
      ...options,
      preserveHipPosition,
    });
    for (const bone of mappedBones) {
      const q = bone.quaternion.clone();
      const prev = prevQuat.get(bone);
      if (prev && prev.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
      prevQuat.set(bone, q);
      quatValues.get(bone)!.push(q.x, q.y, q.z, q.w);

      const posArr = posValues.get(bone);
      if (posArr) {
        const p = bone.position.clone();
        if (options.useFirstFramePosition) {
          if (!firstHipPos) firstHipPos = p.clone();
          p.sub(firstHipPos);
        }
        posArr.push(p.x, p.y, p.z);
      }
    }
  }

  mixer.stopAllAction();
  sourceClone.traverse((o) => {
    if (o instanceof SkinnedMesh && o.skeleton) o.skeleton.dispose();
  });
  targetClone.traverse((o) => {
    if (o instanceof SkinnedMesh && o.skeleton) o.skeleton.dispose();
  });

  const tracks: KeyframeTrack[] = [];
  for (const bone of mappedBones) {
    const boneName = options.getBoneName
      ? options.getBoneName(bone)
      : bone.name;
    tracks.push(
      new QuaternionKeyframeTrack(
        `${boneName}.quaternion`,
        times,
        quatValues.get(bone)!,
      ),
    );
    const posArr = posValues.get(bone);
    if (posArr) {
      tracks.push(
        new VectorKeyframeTrack(`${boneName}.position`, times, posArr),
      );
    }
  }

  return new AnimationClip(clip.name, duration, tracks);
}
