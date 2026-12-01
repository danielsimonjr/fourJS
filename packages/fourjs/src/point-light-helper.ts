import { octahedronGeometry, wireframeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import type { ColorRGB } from "@fourjs/math";
import { Mesh } from "@fourjs/render";
import {
  resolveWorldTransform,
  setNodeWorldMatrix,
  type PointLight,
} from "@fourjs/scene";

/** A fixed-radius wireframe marker that follows the point light's world pose and color. */
export class PointLightHelper extends Mesh<UnlitMaterial> {
  constructor(
    readonly light: PointLight,
    radius = 1,
    public color?: ColorRGB,
  ) {
    const solid = octahedronGeometry({ radius });
    const lines = wireframeGeometry(solid);
    solid.dispose();
    super(lines, new UnlitMaterial());
    this.castShadow = this.receiveShadow = false;
    this.update();
  }

  /** Refreshes the emitter transform and uses the current light color unless an override is set. */
  update(): this {
    setNodeWorldMatrix(this, resolveWorldTransform(this.light));
    const [r, g, b] = this.color ?? this.light.color;
    this.material.setColor(r, g, b);
    return this;
  }

  /** Releases the helper's geometry and material. */
  override dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    super.dispose();
  }
}
