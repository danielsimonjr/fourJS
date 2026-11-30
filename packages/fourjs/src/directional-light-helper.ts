import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Matrix4, Vector3, type ColorRGB } from "@fourjs/math";
import { Mesh } from "@fourjs/render";
import {
  resolveWorldTransform,
  setNodeWorldMatrix,
  type DirectionalLight,
  type Node,
} from "@fourjs/scene";

/** Displays a directional emitter's square and a line ending at the selected target node. */
export class DirectionalLightHelper extends Mesh<UnlitMaterial> {
  readonly #basis = new Matrix4();
  readonly #origin = new Vector3();
  readonly #end = new Vector3();
  readonly #up = new Vector3(0, 1, 0);

  constructor(
    readonly light: DirectionalLight,
    size = 1,
    public target?: Node,
    public color?: ColorRGB,
  ) {
    if (!Number.isFinite(size) || size < 0)
      throw new RangeError(
        "Directional helper size must be finite and nonnegative.",
      );
    super(
      new BufferGeometry({
        mode: "lines",
        positions: Float32Array.of(
          -size,
          size,
          0,
          size,
          size,
          0,
          size,
          -size,
          0,
          -size,
          -size,
          0,
          0,
          0,
          0,
          0,
          0,
          1,
        ),
        indices: Uint16Array.of(0, 1, 1, 2, 2, 3, 3, 0, 4, 5),
      }),
      new UnlitMaterial(),
    );
    this.castShadow = this.receiveShadow = false;
    this.update();
  }

  /** Updates the target line, emitter position and color. Without a target the line follows the light's native forward axis for one unit. */
  update(): this {
    this.#origin.setFromMatrixPosition(resolveWorldTransform(this.light));
    if (this.target)
      this.#end.setFromMatrixPosition(resolveWorldTransform(this.target));
    else this.light.getWorldDirection(this.#end).add(this.#origin);
    const distance = Math.fround(this.#end.distanceTo(this.#origin));
    if (this.geometry.positions[17] !== distance) {
      this.geometry.positions[17] = distance;
      this.geometry.markDirty();
    }
    this.#basis
      .lookAt(this.#end, this.#origin, this.#up)
      .setPosition(this.#origin);
    setNodeWorldMatrix(this, this.#basis);
    const [r, g, b] = this.color ?? this.light.color;
    this.material.setColor(r, g, b);
    return this;
  }

  /** Releases the helper's wire geometry and material. */
  override dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    super.dispose();
  }
}
