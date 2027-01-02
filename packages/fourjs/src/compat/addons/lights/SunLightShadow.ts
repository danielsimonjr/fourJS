import type { DirectionalLight as NativeDirectionalLight } from "@fourjs/scene";
import { OrthographicCamera } from "../../cameras.js";
import type { Matrix4 } from "../../math.js";
import type { ShadowLight } from "../../shadow-map.js";
import { LightShadow } from "../../shadows.js";
import type { Object3D } from "../../object3d.js";

/** Light source accepted by {@link SunLightShadow.updateMatrices}. */
export interface SunLightShadowTarget extends Object3D {
  readonly target: Object3D;
}

/** Orthographic shadow projection and frustum helper for {@link SunLight}. */
export class SunLightShadow extends LightShadow<OrthographicCamera> {
  readonly isSunLightShadow = true;

  constructor(light: NativeDirectionalLight) {
    super(new OrthographicCamera(-5, 5, 5, -5, 0.5, 500), light);
  }

  /** Returns the biased world-to-shadow-map projection matrix. */
  getMatrix(): Matrix4 {
    return this.matrix;
  }

  /** Refresh the directional projection from a light or another aimed object. */
  override updateMatrices(
    light: ShadowLight | SunLightShadowTarget,
    viewportIndex = 0,
  ): void {
    // The directional path uses only the source and target world positions.
    super.updateMatrices(light as ShadowLight, viewportIndex);
  }
}
