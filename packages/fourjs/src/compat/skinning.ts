import {
  BufferGeometry as NativeGeometry,
  normalizeSkinWeights,
} from "@fourjs/geometry";
import type { Vector3 as NativeVector } from "@fourjs/math";
import { resolveWorldTransform } from "@fourjs/scene";
import { MeshBasicMaterial } from "./basic.js";
import { AttachedBindMode, DetachedBindMode } from "./constants.js";
import { BufferGeometry, Float16BufferAttribute } from "./geometry.js";
import { reference, type ResourceTables } from "./json-resources.js";
import { Box3, Matrix4, Sphere, Vector3 } from "./math.js";
import { Mesh, type MeshSurface } from "./mesh.js";
import type { Intersection, Raycaster } from "./raycaster.js";
import { Skeleton, checkBind } from "./skeleton.js";

export { Bone, Skeleton } from "./skeleton.js";

// Preserve the original vertex numbering and per-corner influences. Welding
// a rest-pose seam would incorrectly attach both sides to the same joint.
function wireframe(source: NativeGeometry) {
  const n = source.indices?.length ?? source.vertexCount;
  if (n > 16_777_216)
    throw new RangeError("Skin wireframe exceeds the index limit.");
  const Index = source.vertexCount <= 65536 ? Uint16Array : Uint32Array;
  const indices = new Index(2 * n);
  for (let i = 0; i < n; i++) {
    indices[2 * i] = source.indices?.[i] ?? i;
    const next = i % 3 === 2 ? i - 2 : i + 1;
    indices[2 * i + 1] = source.indices?.[next] ?? next;
  }
  return new NativeGeometry({
    mode: "lines",
    positions: source.positions,
    joints: source.joints,
    weights: source.weights,
    colors: source.colors,
    uvs: source.uvs,
    indices,
  });
}

/** A joint-deformed mesh backed by native CPU skinning for rendering, bounds and picking. */
export class SkinnedMesh<
  G extends BufferGeometry = BufferGeometry,
  M extends MeshSurface = MeshBasicMaterial,
> extends Mesh<G, M> {
  readonly isSkinnedMesh = true;
  override type = "SkinnedMesh";
  bindMode: typeof AttachedBindMode | typeof DetachedBindMode =
    AttachedBindMode;
  readonly bindMatrix = new Matrix4();
  readonly bindMatrixInverse = new Matrix4();
  skeleton!: Skeleton;
  boundingBox: Box3 | null = null;
  boundingSphere: Sphere | null = null;
  readonly #matrix = new Matrix4();
  readonly #point = new Vector3();
  readonly #input = new Vector3();
  #wire?: NativeGeometry;
  #source?: NativeGeometry;
  #version = -1;
  #jointCount = -1;
  constructor(geometry?: G, material?: M) {
    super(geometry, material);
    this.native.skinningMode = "cpu";
  }
  #validate(source: NativeGeometry, count: number) {
    if (
      source === this.#source &&
      this.#version === source.version &&
      this.#jointCount === count
    )
      return;
    if (source.mode !== "triangles")
      throw new RangeError("SkinnedMesh requires triangle geometry.");
    if (
      source.vertexCount &&
      (!source.joints ||
        !source.weights ||
        source.joints.some((j) => j >= count) ||
        !source.weights.every(Number.isFinite))
    )
      throw new RangeError(
        "SkinnedMesh requires four valid joint indices and finite weights per vertex.",
      );
    this.#source = source;
    this.#version = source.version;
    this.#jointCount = count;
    this.#wire?.dispose();
    this.#wire = undefined;
  }
  /** Bind in a supplied frame or capture the current mesh and joint world matrices. */
  bind(skeleton: Skeleton, bindMatrix?: Matrix4): void {
    const frame = bindMatrix ?? resolveWorldTransform(this.native);
    checkBind(frame);
    this.#validate(this.geometry.native, skeleton.native.jointCount);
    if (!bindMatrix) skeleton.calculateInverses();
    this.skeleton = skeleton;
    this.bindMatrix.copy(frame);
    this.syncResources();
  }
  /** Reset all joints to their saved bind pose. */
  pose(): void {
    this.skeleton.pose();
  }
  #inverse() {
    if (this.bindMode === AttachedBindMode)
      this.bindMatrixInverse.copy(resolveWorldTransform(this.native)).invert();
    else if (this.bindMode === DetachedBindMode)
      this.bindMatrixInverse.copy(this.bindMatrix).invert();
    else throw new RangeError("Unknown skin bind mode.");
  }
  override updateWorldMatrix(
    parents: boolean,
    children: boolean,
    force = false,
  ): void {
    super.updateWorldMatrix(parents, children, force);
    this.#inverse();
  }
  override syncResources(): void {
    if (!this.skeleton) {
      this.native.skeleton = null;
      super.syncResources();
      return;
    }
    const source = this.geometry.native;
    const rig = this.skeleton.native;
    this.#validate(source, rig.jointCount);
    this.#inverse();
    this.skeleton.update();
    const mesh = this.native;
    const binding = rig.bindings.get(mesh);
    const detached = this.bindMode === DetachedBindMode;
    if (
      !binding ||
      binding.matrix !== this.bindMatrix ||
      binding.detached !== detached
    )
      rig.bindings.set(mesh, { matrix: this.bindMatrix, detached });
    const geometry = this.material.wireframe
      ? (this.#wire ??= wireframe(source))
      : source;
    if (geometry === this.#wire)
      geometry.setDrawRange(
        2 * source.drawRange.start,
        2 * source.drawRange.count,
      );
    // Reading mesh.geometry would compute the CPU pose before assigning the
    // new material. Compare the authored buffer to retain the native cache.
    if (mesh.bindGeometry !== geometry) mesh.geometry = geometry;
    mesh.material = this.material.native;
    mesh.skeleton = rig;
    mesh.frustumCulled = this.frustumCulled;
    mesh.castShadow = this.castShadow;
    mesh.receiveShadow = this.receiveShadow;
    mesh.renderOrder = this.renderOrder;
  }
  /** Normalize all four channels and write back to the original editable stream. */
  normalizeSkinWeights(): void {
    const geometry = this.geometry.native;
    const attr = this.geometry.getAttribute("skinWeight");
    const weights = geometry.weights;
    if (!weights || !weights.every(Number.isFinite))
      throw new TypeError("Missing or nonfinite skin weights.");
    if (
      !attr.normalized &&
      !(attr.array instanceof Float32Array) &&
      !(attr instanceof Float16BufferAttribute)
    )
      throw new TypeError("Skin weights must be floating point or normalized.");
    normalizeSkinWeights(geometry);
    if (weights !== attr.array)
      for (let i = 0; i < weights.length; i++)
        attr.setComponent(i >> 2, i % 4, weights[i]);
    attr.needsUpdate = true;
  }
  /** Deform a caller-supplied bind-space point with this vertex's four joint influences. */
  applyBoneTransform<T extends NativeVector>(index: number, target: T): T {
    const source = this.geometry.native;
    this.#validate(source, this.skeleton.native.jointCount);
    if (!Number.isInteger(index) || index < 0 || index >= source.vertexCount)
      throw new RangeError("Skin vertex index is out of bounds.");
    this.#inverse();
    this.#input.copy(target);
    target.set(0, 0, 0);
    for (let i = index * 4; i < index * 4 + 4; i++) {
      const weight = source.weights![i];
      if (!weight) continue;
      const slot = source.joints![i];
      this.#matrix
        .multiplyMatrices(
          this.bindMatrixInverse,
          resolveWorldTransform(this.skeleton.bones[slot].native),
        )
        .multiply(this.skeleton.boneInverses[slot])
        .multiply(this.bindMatrix);
      target.addScaledVector(
        this.#point.copy(this.#input).applyMatrix4(this.#matrix),
        weight,
      );
    }
    return target;
  }
  override getVertexPosition<T extends NativeVector>(
    index: number,
    target: T,
  ): T {
    super.getVertexPosition(index, target);
    return this.applyBoneTransform(index, target);
  }
  /** Compute current mesh-local extents from the same pose used by the renderer. */
  computeBoundingBox(): void {
    this.syncResources();
    const box = (this.boundingBox ??= new Box3()).makeEmpty();
    const p = this.native.geometry.positions;
    for (let i = 0; i < p.length; i += 3)
      box.expandByPoint(this.#point.fromArray(p, i));
  }
  /** Expand around posed vertices in authored order. */
  computeBoundingSphere(): void {
    this.syncResources();
    const sphere = (this.boundingSphere ??= new Sphere()).makeEmpty();
    const p = this.native.geometry.positions;
    for (let i = 0; i < p.length; i += 3)
      sphere.expandByPoint(this.#point.fromArray(p, i));
    // A shift of the center can round the farthest squared distance above
    // radius². Keep every boundary vertex inside the final culling volume.
    let radiusSq = sphere.radius * sphere.radius;
    for (let i = 0; i < p.length; i += 3)
      radiusSq = Math.max(
        radiusSq,
        this.#point.fromArray(p, i).distanceToSquared(sphere.center),
      );
    if (radiusSq > sphere.radius * sphere.radius)
      sphere.radius = Math.sqrt(radiusSq) * (1 + Number.EPSILON);
  }
  override raycast(raycaster: Raycaster, hits: Intersection[]): void {
    this.syncResources();
    const draw = this.native.bindGeometry;
    try {
      super.raycast(raycaster, hits);
    } finally {
      if (this.native.bindGeometry !== draw) this.native.geometry = draw;
    }
  }
  override copy(source: SkinnedMesh<G, M>, recursive = true): this {
    this.skeleton = source.skeleton;
    this.bindMatrix.copy(source.bindMatrix);
    this.bindMode = source.bindMode;
    this.bindMatrixInverse.copy(source.bindMatrixInverse);
    this.boundingBox = source.boundingBox?.clone() ?? null;
    this.boundingSphere = source.boundingSphere?.clone() ?? null;
    return super.copy(source, recursive);
  }
  protected override writeResources(
    object: Record<string, unknown>,
    tables: ResourceTables,
  ) {
    super.writeResources(object, tables);
    object.bindMode = this.bindMode;
    object.bindMatrix = this.bindMatrix.toArray();
    if (this.skeleton)
      object.skeleton = reference(tables, "skeletons", this.skeleton);
  }
  /** Release the pose cache, leaving shared bones, geometry and material alive. */
  override dispose(): void {
    this.#wire?.dispose();
    this.native.dispose();
    super.dispose();
  }
}
