import {
  Bone as NativeBone,
  Group,
  captureSkeletonBindPose,
  restoreSkeletonBindPose,
} from "@fourjs/scene";
import { Texture, stageSkinPalette } from "@fourjs/render";
import { BoundSkeleton } from "../three-object-rigs.js";
import { doc, id, records, vector } from "../three-object-data.js";
import { FloatType } from "./constants.js";
import { MathUtils, Matrix4 } from "./math.js";
import { Object3D } from "./object3d.js";
import { NearestFilter, RGBAFormat } from "./texture.js";

/** A joint in the same native node hierarchy as the mesh and its animations. */
export class Bone extends Object3D {
  readonly isBone = true;
  override type = "Bone";
  declare readonly native: NativeBone;
  constructor() {
    super(new NativeBone());
  }
}

// An identity transform gives a world-relative palette, independent of each
// mesh's attached or detached bind space. Do not mutate a caller's scene.
let world: Group | undefined;
function bindWorld() {
  return (world ??= new Group());
}

/** A native RGBA32F upload with a shared, directly editable joint palette. */
class BoneTexture {
  readonly native: Texture;
  readonly image: { data: Float32Array; width: number; height: number };
  readonly type = FloatType;
  readonly format = RGBAFormat;
  readonly minFilter = NearestFilter;
  readonly magFilter = NearestFilter;
  constructor(data: Float32Array, side: number) {
    this.image = { data, width: side, height: side };
    this.native = new Texture({
      ...this.image,
      format: "rgba32float",
      filter: "nearest",
    });
  }
  get version() {
    return this.native.version;
  }
  set needsUpdate(value: boolean) {
    if (value) this.native.markDirty();
  }
  dispose() {
    this.native.dispose();
  }
}

function validateCount(count: number) {
  if (count > 65536)
    throw new RangeError("A skeleton may address at most 65,536 joints.");
}

/** Reject singular or non-affine bind frames before they affect posed vertices. */
export function checkBind(matrix: Matrix4) {
  const e = matrix.elements;
  const d = matrix.determinant();
  if (
    !Number.isFinite(d) ||
    d === 0 ||
    !Number.isFinite(Math.fround(e[12])) ||
    !Number.isFinite(Math.fround(e[13])) ||
    !Number.isFinite(Math.fround(e[14])) ||
    e[3] !== 0 ||
    e[7] !== 0 ||
    e[11] !== 0 ||
    e[15] !== 1
  )
    throw new RangeError("Expected an invertible affine bind matrix.");
}

/** Ordered bones, inverse binds and an independently updated world-space joint palette. */
export class Skeleton {
  uuid = MathUtils.generateUUID();
  bones: Bone[];
  boneInverses: Matrix4[];
  boneMatrices: Float32Array = new Float32Array();
  boneTexture: BoneTexture | null = null;
  #native?: BoundSkeleton;
  readonly #packed = new Matrix4();
  constructor(
    bones: readonly Bone[] = [],
    boneInverses: readonly Matrix4[] = [],
  ) {
    validateCount(bones.length);
    this.bones = bones.slice();
    this.boneInverses = boneInverses.slice();
    this.init();
  }
  /** Rebuild after changing the joint list. An empty rig is valid until binding. */
  init(): void {
    const { bones } = this;
    validateCount(bones.length);
    if (!this.boneInverses.length && bones.length) this.calculateInverses();
    if (this.boneInverses.length !== bones.length)
      throw new RangeError(
        "Skeleton inverse bind count differs from its bones.",
      );
    const data = new Float32Array(16 * bones.length);
    this.#pack(data);
    const rig = bones.length
      ? new BoundSkeleton(
          bones.map((b) => b.native),
          data,
        )
      : undefined;
    this.dispose();
    this.#native = rig;
    this.boneMatrices = new Float32Array(data.length);
  }
  #pack(data: Float32Array, joints?: readonly NativeBone[]) {
    if (
      this.boneInverses.length * 16 !== data.length ||
      this.bones.length !== this.boneInverses.length
    )
      throw new RangeError(
        "Reinitialize the skeleton after changing its joints.",
      );
    for (let i = 0; i < this.boneInverses.length; i++) {
      if (joints && joints[i] !== this.bones[i].native)
        throw new RangeError(
          "Reinitialize the skeleton after reordering its joints.",
        );
      const bind = this.boneInverses[i];
      data.set(bind.elements, 16 * i);
      // Reject inverse binds that become singular or non-finite in the palette.
      checkBind(this.#packed.fromArray(data, 16 * i));
    }
  }
  /** Native nonempty rig. Multiple meshes may bind to it in distinct coordinate frames. */
  get native() {
    if (!this.#native)
      throw new RangeError("A skinned mesh needs at least one bone.");
    return this.#native;
  }
  /** Capture the current world transforms of the joints as the rest pose. */
  calculateInverses(): void {
    validateCount(this.bones.length);
    if (!this.bones.length) {
      this.boneInverses = [];
      return;
    }
    const captured = captureSkeletonBindPose(
      this.bones.map((b) => b.native),
      bindWorld(),
    );
    this.boneInverses = this.bones.map((_, i) =>
      new Matrix4().fromArray(captured.inverseBindMatrices, 16 * i),
    );
  }
  /** Restore local transforms without moving intermediate groups or the root frame. */
  pose(): void {
    if (!this.#native) return;
    this.#pack(this.#native.inverseBindMatrices, this.#native.bones);
    restoreSkeletonBindPose(this.#native, bindWorld());
    for (const bone of this.bones) bone.updateWorldMatrix(true, false, true);
  }
  /** Publish the current world-space palette and any requested float texture. */
  update(): void {
    const rig = this.#native;
    if (!rig) return;
    this.#pack(rig.inverseBindMatrices, rig.bones);
    rig.update(bindWorld());
    stageSkinPalette(rig.jointMatrices, this.boneMatrices);
    if (this.boneTexture) this.boneTexture.needsUpdate = true;
  }
  /** Allocate a square float image with four consecutive RGBA texels per joint. */
  computeBoneTexture(): this {
    validateCount(this.bones.length);
    const side = Math.max(4, 4 * Math.ceil(Math.sqrt(this.bones.length / 4)));
    const data = new Float32Array(4 * side * side);
    stageSkinPalette(this.boneMatrices, data);
    const texture = new BoneTexture(data, side);
    this.dispose();
    this.boneMatrices = data;
    this.boneTexture = texture;
    texture.needsUpdate = true;
    return this;
  }
  getBoneByName(name: string) {
    return this.bones.find((b) => b.name === name);
  }
  /** Share the joint hierarchy and retain separate writable inverse and palette data. */
  clone() {
    return new Skeleton(
      this.bones,
      this.boneInverses.map((m) => m.clone()),
    );
  }
  toJSON() {
    return {
      metadata: {
        version: 4.7,
        type: "Skeleton",
        generator: "Skeleton.toJSON",
      },
      bones: this.bones.map((b) => b.uuid),
      boneInverses: this.boneInverses.map((m) => m.toArray()),
      uuid: this.uuid,
    };
  }
  /** Resolve every bone UUID against an existing scene before publishing the rig. */
  fromJSON(
    input: unknown,
    bones: Record<string, Object3D> | Map<string, Object3D>,
  ): this {
    const d = doc(input),
      uuid = id(d.uuid),
      entries = records(d.bones),
      matrices = records(d.boneInverses);
    validateCount(entries.length);
    if (entries.length !== matrices.length || !entries.length)
      throw new RangeError(
        "Invalid skeletons table: missing joints or inverse binds.",
      );
    const joints = entries.map((key) => {
      const name = id(key);
      const node =
        bones instanceof Map
          ? bones.get(name)
          : Object.hasOwn(bones, name)
            ? bones[name]
            : undefined;
      if (!(node instanceof Bone))
        throw new RangeError("Skeleton joint must resolve to a Bone.");
      return node;
    });
    const parsed = new Skeleton(
      joints,
      matrices.map((m) => new Matrix4().fromArray(vector(m, 16))),
    );
    this.dispose();
    this.uuid = uuid;
    this.bones = parsed.bones;
    this.boneInverses = parsed.boneInverses;
    this.#native = parsed.native;
    this.boneMatrices = parsed.boneMatrices;
    return this;
  }
  /** Release the optional image only. Bones and geometry belong to their owners. */
  dispose(): void {
    this.boneTexture?.dispose();
    this.boneTexture = null;
  }
}
