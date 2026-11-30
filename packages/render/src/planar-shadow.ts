import { StencilState, UnlitMaterial, type Material } from "@fourjs/materials";
import { Matrix4, type Plane, type Vector4 } from "@fourjs/math";
import { resolveWorldTransform } from "@fourjs/scene";
import type { Mesh } from "./mesh.js";
import { Renderable } from "./renderable.js";

/** A hard shadow projected onto a world-space plane. The caster owns its geometry and pose. */
export class PlanarShadow extends Renderable<UnlitMaterial> {
  readonly #projection = new Matrix4();
  readonly #parentInverse = new Matrix4();
  readonly #appearance: UnlitMaterial;
  constructor(readonly caster: Mesh<Material | readonly Material[]>) {
    const appearance = new UnlitMaterial({
      color: [0, 0, 0, 1],
      opacity: 0.6,
      transparent: true,
      depthWrite: false,
      side: "double",
      stencil: new StencilState({ func: "equal", ref: 0, passOp: "increment" }),
    });
    super(caster.bindGeometry, appearance, {
      frustumCulled: false,
      castShadow: false,
      receiveShadow: false,
    });
    this.#appearance = appearance;
    this.transform.matrixAutoUpdate = false;
  }

  /** Authored geometry supplies the source element range even when the current pose has private vertex buffers. */
  get bindGeometry() {
    return this.caster.bindGeometry;
  }

  /** Light is a world-space position (w=1) or direction toward the light (w=0).
   * Returns false when the light is coplanar or parallel, leaving the last valid pose available.
   * Call after moving the caster, its shadow parent, the plane or the light.
   */
  update(plane: Plane, light: Vector4): boolean {
    const { x, y, z } = plane.normal,
      d = plane.constant;
    const dot = x * light.x + y * light.y + z * light.z + d * light.w;
    if (!Number.isFinite(dot) || !(Math.hypot(x, y, z) > 0))
      throw new RangeError(
        "A planar shadow needs a finite light and nonzero plane normal.",
      );
    if (dot === 0) return false;
    // I - light * plane^T / dot fixes points on the receiver (w stays positive)
    // and projects the caster along rays from the light, including for oblique planes.
    const lx = light.x / dot,
      ly = light.y / dot,
      lz = light.z / dot,
      lw = light.w / dot;
    const projected = this.#projection
      .set(
        1 - lx * x,
        -lx * y,
        -lx * z,
        -lx * d,
        -ly * x,
        1 - ly * y,
        -ly * z,
        -ly * d,
        -lz * x,
        -lz * y,
        1 - lz * z,
        -lz * d,
        -lw * x,
        -lw * y,
        -lw * z,
        1 - lw * d,
      )
      .multiply(resolveWorldTransform(this.caster));
    if (this.parent) {
      const parent = resolveWorldTransform(this.parent);
      if (parent.determinant() === 0)
        throw new RangeError("Planar shadow parent transform is singular.");
      projected.premultiply(this.#parentInverse.copy(parent).invert());
    }
    this.geometry = this.caster.updateCpuGeometry(undefined, undefined, true);
    this.transform.setLocalMatrix(projected);
    return true;
  }

  /** Releases the shadow's material. The caster retains its geometry and any deformation buffers. */
  dispose(): void {
    this.#appearance.dispose();
  }
}
