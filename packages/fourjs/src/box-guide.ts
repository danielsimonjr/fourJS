import { boxLineGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Box3, Matrix4, Vector3 } from "@fourjs/math";
import { Mesh, setBoxFromObject } from "@fourjs/render";
import { setNodeWorldMatrix, type Node } from "@fourjs/scene";

/** A wireframe around a world-space box or the current world bounds of a scene subtree. */
export class BoxGuide extends Mesh<UnlitMaterial> {
  readonly #bounds = new Box3();
  readonly #matrix = new Matrix4();
  readonly #center = new Vector3();
  readonly #size = new Vector3();

  constructor(
    public target: Box3 | Node,
    color: readonly [number, number, number, number] = [1, 1, 0, 1],
  ) {
    super(boxLineGeometry(), new UnlitMaterial({ color }));
    this.castShadow = this.receiveShadow = false;
    this.update();
  }

  /** Refreshes bounds after target edits and hides empty boxes. Place the guide outside a tracked subtree. */
  update(): this {
    const bounds =
      this.target instanceof Box3
        ? this.target
        : setBoxFromObject(this.#bounds, this.target);
    this.visible = !bounds.isEmpty();
    if (this.visible) {
      bounds.getSize(this.#size);
      bounds.getCenter(this.#center);
      this.#matrix
        .makeScale(this.#size.x, this.#size.y, this.#size.z)
        .setPosition(this.#center);
      setNodeWorldMatrix(this, this.#matrix);
    }
    return this;
  }

  /** Tracks the same target and color as another guide, keeping independent wireframe resources. */
  copy(source: BoxGuide): this {
    this.target = source.target;
    this.material.setColor(...source.material.color);
    return this.update();
  }

  /** Releases the guide's owned wireframe geometry and material. */
  override dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    super.dispose();
  }
}
