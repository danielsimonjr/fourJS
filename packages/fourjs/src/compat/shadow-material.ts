import { ShadowMaterial as NativeShadow } from "@fourjs/materials";
import {
  MaterialColor,
  type Color,
  type ColorRepresentation,
} from "./basic.js";
import { Material, type MaterialParameters } from "./material.js";

/** Shadow receivers use the scene's fog and a single working-space tint. */
export interface ShadowMaterialParameters extends MaterialParameters {
  color?: ColorRepresentation;
  fog?: boolean;
}

/** A transparent surface whose opacity is multiplied by native shadow coverage. */
export class ShadowMaterial extends Material {
  readonly isShadowMaterial = true;
  override readonly type = "ShadowMaterial";
  // r187 enables depth writes by default, even for this transparent material.
  protected override nativeMaterial = new NativeShadow({ depthWrite: true });
  readonly #color = new MaterialColor((r, g, b) =>
    this.nativeMaterial.setColor(r, g, b),
  );

  constructor(options: ShadowMaterialParameters = {}) {
    super();
    try {
      this.#color.setHex(0);
      this.setValues(options);
    } catch (error) {
      this.dispose();
      throw error;
    }
  }
  override get native() {
    return this.nativeMaterial;
  }
  get color(): Color {
    return this.#color;
  }
  set color(value: Color) {
    this.#color.copy(value);
  }
  get fog(): boolean {
    return true;
  }
  set fog(enabled: boolean) {
    if (enabled !== true)
      throw new TypeError("ShadowMaterial cannot bypass scene fog.");
  }
  override setValues(options: ShadowMaterialParameters, copyUserData = true) {
    if (
      ("map" in options && options.map != null) ||
      ("alphaMap" in options && options.alphaMap != null) ||
      ("alphaTest" in options && options.alphaTest) ||
      ("vertexColors" in options && options.vertexColors)
    )
      throw new TypeError("ShadowMaterial supports a constant tint only.");
    if (options.fog !== undefined) this.fog = options.fog;
    if (options.color !== undefined) this.#color.set(options.color);
    super.setValues(options, copyUserData);
  }
  override copy(source: ShadowMaterial): this {
    this.setValues(source);
    return this;
  }
  override clone(): ShadowMaterial {
    return new ShadowMaterial(this);
  }
  override toJSON(meta?: unknown): Record<string, unknown> {
    return { ...super.toJSON(meta), color: this.color.getHex(), fog: this.fog };
  }
}
