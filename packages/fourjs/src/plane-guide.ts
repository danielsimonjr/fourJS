import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Matrix4, Vector3, type Plane } from "@fourjs/math";
import { Mesh } from "@fourjs/render";

const origin = /* @__PURE__ */ new Vector3();
const up = /* @__PURE__ */ new Vector3(0, 1, 0);

/** A square and translucent face visualizing a mutable plane in the guide parent's local coordinates. */
export class PlaneGuide extends Mesh<UnlitMaterial> {
  readonly face: Mesh<UnlitMaterial>;
  readonly #basis = new Matrix4();

  constructor(
    readonly plane: Plane,
    public size = 1,
    color: readonly [number, number, number] = [1, 1, 0],
  ) {
    const positions = Float32Array.of(1, -1, 0, -1, 1, 0, -1, -1, 0, 1, 1, 0);
    super(
      new BufferGeometry({
        mode: "lines",
        positions,
        indices: Uint16Array.of(0, 1, 1, 2, 2, 3, 3, 1, 1, 2, 2, 0, 0, 3),
      }),
      new UnlitMaterial({ color: [...color, 1] }),
    );
    this.face = new Mesh(
      new BufferGeometry({
        positions: positions.slice(),
        indices: Uint16Array.of(3, 1, 2, 3, 2, 0),
      }),
      new UnlitMaterial({
        color: [...color, 0.2],
        transparent: true,
        depthWrite: false,
      }),
    );
    this.castShadow = this.receiveShadow = false;
    this.face.castShadow = this.face.receiveShadow = false;
    this.add(this.face);
    this.update();
  }

  /** Refreshes placement and size after editing the plane. Accepts non-unit plane equations. */
  update(): this {
    const { normal, constant } = this.plane;
    const length = normal.length();
    if (
      !(length > 0) ||
      !Number.isFinite(length) ||
      !Number.isFinite(constant) ||
      !Number.isFinite(this.size) ||
      this.size < 0
    )
      throw new RangeError(
        "Plane guide requires a finite nonzero normal, finite constant and nonnegative size.",
      );
    // A parallel up vector makes lookAt tilt its view axis to choose a roll.
    // Keep local X fixed instead, so even large horizontal squares stay level.
    if (normal.x === 0 && normal.z === 0)
      this.#basis.makeRotationX(normal.y > 0 ? -Math.PI / 2 : Math.PI / 2);
    else this.#basis.lookAt(normal, origin, up);
    this.rotation.setFromRotationMatrix(this.#basis);
    this.position
      .copy(normal)
      .divideScalar(length)
      .multiplyScalar(-constant / length);
    this.scale.set(this.size / 2, this.size / 2, 1);
    return this;
  }

  /** Releases both meshes and their owned geometry and materials. */
  override dispose(): void {
    this.face.geometry.dispose();
    this.face.material.dispose();
    this.face.dispose();
    this.geometry.dispose();
    this.material.dispose();
    super.dispose();
  }
}
