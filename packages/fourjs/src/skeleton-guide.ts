import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Matrix4, Vector3 } from "@fourjs/math";
import { Mesh } from "@fourjs/render";
import { resolveWorldTransform, type Node, type Skeleton } from "@fourjs/scene";

/** Displays connections between joints in a native skeleton. Call updatePose after animation
 * or reparenting. Each joint connects to its nearest ancestor in the same skeleton.
 */
export class SkeletonGuide extends Mesh<UnlitMaterial> {
  readonly #jointIndices: Map<Node, number>;
  readonly #positions: Float32Array;
  readonly #worldToGuide = new Matrix4();
  readonly #point = new Vector3();
  constructor(
    readonly rig: Skeleton,
    color: readonly [number, number, number, number] = [0, 1, 1, 1],
  ) {
    super(
      new BufferGeometry({
        positions: new Float32Array(rig.bones.length * 3),
        indices: new Uint32Array(),
        mode: "lines",
      }),
      new UnlitMaterial({ color }),
    );
    this.#jointIndices = new Map(rig.bones.map((joint, i) => [joint, i]));
    this.#positions = new Float32Array(rig.bones.length * 3);
    this.updatePose();
  }

  /** Updates line endpoints in this guide's local space, independent of the rig's parent. */
  updatePose(): this {
    const inverse = resolveWorldTransform(this, this.#worldToGuide);
    if (inverse.determinant() === 0)
      throw new RangeError(
        "Skeleton guide world transform must be invertible.",
      );
    inverse.invert();
    const links: number[] = [];
    for (const [i, joint] of this.rig.bones.entries()) {
      const p = this.#point
        .setFromMatrixPosition(resolveWorldTransform(joint))
        .applyMatrix4(inverse);
      this.#positions.set([p.x, p.y, p.z], i * 3);
      let ancestor = joint.parent;
      while (ancestor && !this.#jointIndices.has(ancestor))
        ancestor = ancestor.parent;
      if (ancestor) links.push(this.#jointIndices.get(ancestor)!, i);
    }
    if (!this.#positions.every(Number.isFinite))
      throw new RangeError(
        "Skeleton guide endpoints must fit finite float32 coordinates.",
      );
    const g = this.geometry;
    const changed = this.#positions.some((v, i) => v !== g.positions[i]);
    const topology = g.indices;
    const relink =
      !topology ||
      topology.length !== links.length ||
      links.some((v, i) => v !== topology[i]);
    if (changed) g.positions.set(this.#positions);
    if (relink) g.indices = new Uint32Array(links);
    else if (changed) g.markDirty();
    return this;
  }

  /** Releases this guide's line geometry and material. The rig may be shared by other meshes. */
  override dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    super.dispose();
  }
}
