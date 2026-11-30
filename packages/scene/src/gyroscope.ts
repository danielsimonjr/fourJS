import { FourError } from "@fourjs/core";
import { Matrix4, Quaternion, Vector3 } from "@fourjs/math";
import { Group } from "./group.js";

/** Follows the parent's translation and scale while retaining its locally authored orientation in world space. */
export class Gyroscope extends Group {
  readonly #basis = new Matrix4();
  readonly #position = new Vector3();
  readonly #scale = new Vector3();
  readonly #rotation = new Quaternion();

  protected override get inheritsRotation(): boolean {
    return false;
  }

  override localMatrixFromWorld(
    parent: Matrix4,
    world: Matrix4,
    out: Matrix4,
  ): Matrix4 {
    this.#basis.copy(world);
    const reflected = world.determinantAffine() < 0;
    if (reflected) for (let i = 0; i < 3; i++) this.#basis.elements[i] *= -1;
    this.#basis.decompose(this.#position, this.#rotation, this.#scale);
    if (reflected) this.#scale.x *= -1;
    this.#basis.compose(this.#position, this.#rotation, this.#scale);
    if (
      !this.#basis.elements.every(
        (v, i) =>
          Math.abs(v - world.elements[i]) <= 1e-10 * Math.max(1, Math.abs(v)),
      )
    )
      throw new FourError(
        "INVALID_SCENE_GRAPH",
        "A gyroscope cannot preserve a sheared world transform under a parent.",
      );
    this.#position.applyMatrix4(out.copy(parent).invert());
    // Each local axis is stretched by its parent's basis before inherited rotation is removed.
    out.makeRotationFromQuaternion(this.#rotation).premultiply(parent);
    const e = out.elements;
    this.#scale.x /=
      Math.hypot(e[0], e[1], e[2]) * (parent.determinantAffine() < 0 ? -1 : 1);
    this.#scale.y /= Math.hypot(e[4], e[5], e[6]);
    this.#scale.z /= Math.hypot(e[8], e[9], e[10]);
    return out.compose(this.#position, this.#rotation, this.#scale);
  }

  override composeWorldMatrix(
    parent: Matrix4,
    local: Matrix4,
    out: Matrix4,
  ): Matrix4 {
    // A reflected affine transform decomposes with the negative scale on X in Three.js.
    this.#basis.copy(local);
    if (local.determinantAffine() < 0) {
      for (let i = 0; i < 3; i++) this.#basis.elements[i] *= -1;
    }
    this.#basis.decompose(this.#position, this.#rotation, this.#scale);
    super.composeWorldMatrix(parent, local, out);
    this.#position.setFromMatrixPosition(out);
    this.#scale.setFromMatrixScale(out);
    if (out.determinantAffine() < 0) this.#scale.x *= -1;
    return out.compose(this.#position, this.#rotation, this.#scale);
  }
}
