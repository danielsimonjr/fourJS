import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Matrix4, Vector3, type ColorRGB } from "@fourjs/math";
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

  /** Assigns separate colors to the child and parent endpoints of every bone link, including joints shared by adjacent links. */
  setColors(child: ColorRGB = [0, 0, 1], parent: ColorRGB = [0, 1, 0]): this {
    if (![...child, ...parent].every((v) => Number.isFinite(Math.fround(v))))
      throw new RangeError(
        "Skeleton guide endpoint colors must fit finite float32 values.",
      );
    const count = this.rig.bones.length;
    const geometry = this.geometry;
    if (!geometry.colors) {
      // A joint is a child on its incoming link and a parent on each outgoing link.
      // Duplicate the vertex bank so those roles can carry different colors.
      const positions = new Float32Array(count * 6);
      positions.set(this.#positions);
      positions.set(this.#positions, count * 3);
      geometry.positions = positions;
      geometry.colors = new Float32Array(count * 8);
      const indices = geometry.indices!.slice();
      for (let i = 0; i < indices.length; i += 2) indices[i] += count;
      geometry.indices = indices;
    }
    const colors = geometry.colors;
    for (let i = 0; i < 2 * count; i++) {
      colors.set(i < count ? child : parent, i * 4);
      colors[i * 4 + 3] = 1;
    }
    this.material.setColor(1, 1, 1, this.material.color[3]);
    this.material.vertexColors = true;
    geometry.markDirty();
    return this;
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
      if (ancestor)
        links.push(
          this.#jointIndices.get(ancestor)! +
            (this.geometry.colors ? this.rig.bones.length : 0),
          i,
        );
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
    if (changed) {
      g.positions.set(this.#positions);
      if (g.colors) g.positions.set(this.#positions, this.#positions.length);
    }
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
