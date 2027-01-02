import { reference, type ResourceTables } from "./json-resources.js";
import { raycastMesh, type Raycaster, type Intersection } from "./raycaster.js";
import { Mesh as NativeMesh } from "@fourjs/render";
import { MAX_MORPH_TARGETS } from "@fourjs/geometry";
import { MorphWeights } from "@fourjs/scene";
import { maximumMorphChannels, MorphPose } from "./morph-targets.js";
import type { Material } from "@fourjs/materials";
import { BufferGeometry } from "./geometry.js";
import { drawGeometry } from "./mesh-geometry.js";
import { MeshBasicMaterial } from "./basic.js";
import { Object3D } from "./object3d.js";
import type { Vector3 } from "@fourjs/math";

/** A native-backed material supported by the opt-in Mesh adapter. */
export interface MeshSurface {
  readonly native: Material;
  readonly renderMaterial?: Material;
  readonly visible: boolean;
  readonly wireframe: boolean;
}

/** A triangle mesh sharing geometry and material resources with its copies. */
export class Mesh<
  G extends BufferGeometry = BufferGeometry,
  M extends MeshSurface = MeshBasicMaterial,
> extends Object3D {
  readonly isMesh = true;
  override type = "Mesh";
  declare readonly native: NativeMesh<Material>;
  #pose?: MorphPose;
  morphTargetDictionary?: Record<string, number>;

  /** Fixed-width native storage, shared with the animation mixer and both renderers. */
  get morphTargetInfluences(): Float32Array | undefined {
    return this.native.morphTargetWeights;
  }
  set morphTargetInfluences(values: ArrayLike<number> | undefined) {
    const prior = this.native.getComponent(MorphWeights);
    if (values === undefined) {
      if (prior) this.native.removeComponent(prior);
      this.morphTargetDictionary = undefined;
      return;
    }
    const n = values.length;
    const count = this.geometry.morphAttributes.position?.length;
    if (
      !Number.isSafeInteger(n) ||
      n < 1 ||
      n > maximumMorphChannels ||
      (count && n !== count)
    )
      throw new RangeError("Expected one influence per morph target.");
    const weights = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      if (
        !Number.isFinite(values[i]) ||
        !Number.isFinite(Math.fround(values[i]))
      )
        throw new RangeError("Expected finite morph weights.");
      weights[i] = values[i];
    }
    if (prior?.weights.length === n) prior.weights.set(weights);
    else {
      if (prior) this.native.removeComponent(prior);
      this.native.addComponent(new MorphWeights(weights));
    }
  }
  /** Rebuild target indices and reset the pose after replacing the geometry or palette. */
  updateMorphTargets() {
    const targets = this.geometry.morphAttributes.position;
    if (!targets?.length) {
      this.morphTargetInfluences = undefined;
      return;
    }
    if (targets.length > maximumMorphChannels)
      throw new RangeError("Too many morph channels.");
    const names = targets.map((attr, i) => attr.name || String(i));
    const dictionary = Object.create(null) as Record<string, number>;
    names.forEach((name, i) => {
      dictionary[name] = i;
    });
    const weights = new MorphWeights(names.length, names);
    const prior = this.native.getComponent(MorphWeights);
    if (prior) this.native.removeComponent(prior);
    this.native.addComponent(weights);
    this.morphTargetDictionary = dictionary;
  }
  constructor(
    public geometry: G = new BufferGeometry() as G,
    public material: M = new MeshBasicMaterial() as MeshSurface as M,
  ) {
    super(
      new NativeMesh<Material>(
        drawGeometry(geometry),
        material.renderMaterial ?? material.native,
      ),
    );
    if (geometry.morphAttributes.position?.length) this.updateMorphTargets();
  }
  /** Geometry before skinning, including a CPU pose for palettes larger than four targets.
   * @internal
   */
  poseGeometry() {
    const source = drawGeometry(this.geometry);
    const n = this.geometry.morphAttributes.position?.length;
    const weights = this.morphTargetInfluences;
    if (
      n &&
      (!weights || weights.length !== n || !weights.every(Number.isFinite))
    )
      throw new RangeError(
        "Expected finite influences for every morph target. Call updateMorphTargets after editing the palette.",
      );
    if (n && n > MAX_MORPH_TARGETS)
      return (this.#pose ??= new MorphPose()).update(source, weights!);
    this.#pose?.dispose();
    this.#pose = undefined;
    return source;
  }
  protected drawingGeometry(wireframe: boolean) {
    const source = this.poseGeometry();
    if (wireframe && this.geometry.morphAttributes.position?.length)
      throw new TypeError("Morphed wireframes require a baked pose.");
    return wireframe ? this.geometry.wireframe() : source;
  }
  /** Refresh replaceable resources and draw flags before handing off to the native renderer. */
  syncResources() {
    const g = this.drawingGeometry(this.material.wireframe);
    if (this.native.bindGeometry !== g) this.native.geometry = g;
    this.native.material = this.material.renderMaterial ?? this.material.native;
    this.native.frustumCulled = this.frustumCulled;
    this.native.castShadow = this.castShadow;
    this.native.receiveShadow = this.receiveShadow;
    this.native.renderOrder = this.renderOrder;
  }
  protected override writeResources(
    object: Record<string, unknown>,
    tables: ResourceTables,
  ): void {
    object.geometry = reference(tables, "geometries", this.geometry);
    object.material = reference(tables, "materials", this.material);
  }
  override raycast(raycaster: Raycaster, hits: Intersection[]) {
    raycastMesh(this, raycaster, hits, undefined, this.poseGeometry());
  }
  getVertexPosition<T extends Vector3>(index: number, target: T): T {
    const weights = this.morphTargetInfluences;
    if (weights) {
      const source = this.poseGeometry();
      if (
        !Number.isSafeInteger(index) ||
        index < 0 ||
        index >= source.vertexCount
      )
        throw new RangeError("Invalid morph vertex index.");
      const offset = index * 3;
      target.fromArray(source.positions, offset);
      for (let i = 0; i < Math.min(weights.length, MAX_MORPH_TARGETS); i++) {
        const data =
          i === 0
            ? source.positions1
            : source.extraMorphTargets?.[i - 1]?.positions;
        if (!data || !weights[i]) continue;
        target.x += (data[offset] - source.positions[offset]) * weights[i];
        target.y +=
          (data[offset + 1] - source.positions[offset + 1]) * weights[i];
        target.z +=
          (data[offset + 2] - source.positions[offset + 2]) * weights[i];
      }
      return target;
    }
    const a = this.geometry.getAttribute("position");
    target.set(a.getX(index), a.getY(index), a.getZ(index));
    return target;
  }
  override copy(source: Mesh<G, M>, recursive = true): this {
    super.copy(source, recursive);
    this.geometry = source.geometry;
    this.material = source.material;
    this.morphTargetInfluences = source.morphTargetInfluences;
    this.morphTargetDictionary =
      source.morphTargetDictionary &&
      Object.assign(
        Object.create(null) as Record<string, number>,
        source.morphTargetDictionary,
      );
    this.syncResources();
    return this;
  }
  override dispose() {
    this.#pose?.dispose();
    this.#pose = undefined;
    this.native.dispose();
    super.dispose();
  }
  override clone(recursive = true): this {
    const Constructor = this.constructor as new (
      geometry: G,
      material: M,
    ) => this;
    return new Constructor(this.geometry, this.material).copy(this, recursive);
  }
}
