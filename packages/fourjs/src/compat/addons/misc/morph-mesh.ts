import { MorphWeights } from "@fourjs/scene";
import type { BufferGeometry } from "../../geometry.js";
import { Mesh, type MeshSurface } from "../../mesh.js";

/**
 * Mesh whose `morphTargetInfluences` are the live weights that the renderer
 * reads. The target count comes from the morph streams of the geometry, or from
 * `geometry.userData.morphTargetNames` when the geometry has no streams.
 */
export abstract class MorphMesh<
  G extends BufferGeometry = BufferGeometry,
  M extends MeshSurface = MeshSurface,
> extends Mesh<G, M> {
  #weights = new Float32Array();
  /** Index of each morph target by name. */
  morphTargetDictionary: Record<string, number> = {};

  constructor(geometry?: G, material?: M) {
    super(geometry, material);
    this.#bind();
  }

  /** One weight per morph target. Writes to its elements reach the next draw. */
  get morphTargetInfluences(): Float32Array {
    return this.#weights;
  }

  /** Copies the values. A mesh with morph streams keeps its target count. */
  set morphTargetInfluences(values: ArrayLike<number>) {
    if (values.length !== this.#weights.length) {
      if (this.native.getComponent(MorphWeights))
        throw new RangeError(
          `Expected ${String(this.#weights.length)} morph target influences.`,
        );
      this.#weights = new Float32Array(values.length);
    }
    this.#weights.set(values);
  }

  /** Target names in index order. */
  protected get targetNames(): string[] {
    return Object.entries(this.morphTargetDictionary)
      .sort((a, b) => a[1] - b[1])
      .map(([name]) => name);
  }

  override copy(source: Mesh<G, M>, recursive = true): this {
    super.copy(source, recursive);
    this.#bind();
    if (source instanceof MorphMesh) {
      this.morphTargetInfluences = source.morphTargetInfluences;
      this.morphTargetDictionary = { ...source.morphTargetDictionary };
    }
    return this;
  }

  /** Matches the weights and names to the current geometry. */
  #bind(): void {
    const { positions1, extraMorphTargets } = this.geometry.native;
    const streams = positions1 ? 1 + (extraMorphTargets?.length ?? 0) : 0;
    const authored: unknown = this.geometry.userData.morphTargetNames;
    const names = Array.isArray(authored) ? authored.map(String) : [];
    const count = streams || names.length;
    this.morphTargetDictionary = Object.fromEntries(
      Array.from({ length: count }, (_, i) => [names[i] ?? String(i), i]),
    );
    const previous = this.native.getComponent(MorphWeights);
    if (previous) this.native.removeComponent(previous);
    this.#weights = new Float32Array(count);
    if (streams) this.native.addComponent(new MorphWeights(this.#weights));
  }
}
