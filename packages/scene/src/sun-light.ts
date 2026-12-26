import { Matrix4, Vector3 } from "@fourjs/math";
import { DirectionalLight, type DirectionalLightOptions } from "./light.js";
import { resolveWorldTransform } from "./world-transforms.js";

const position = new Vector3();
const origin = new Vector3();
const up = new Vector3();
const view = new Matrix4();

/** Directional sunlight that tracks the world origin and defaults to two blended shadow cascades. */
export class SunLight extends DirectionalLight {
  /** Selects the solar cascade overlap curve in shadow receivers. */
  readonly isSunLight = true;

  constructor(options: DirectionalLightOptions = {}) {
    // Read properties directly so shadow settings can come from prototype accessors.
    const shadow = options.shadow;
    super({
      color: options.color,
      intensity: options.intensity,
      castShadow: options.castShadow,
      shadow: {
        cascades: shadow?.cascades ?? 2,
        cascadeFade: shadow?.cascadeFade ?? 0.1,
        cascadeDistance: shadow?.cascadeDistance ?? 500,
        near: shadow?.near ?? 0.5,
        far: shadow?.far ?? 500,
        cascadeLambda: shadow?.cascadeLambda,
        cascadeBreaks: shadow?.cascadeBreaks,
        mapSize: shadow?.mapSize,
        bias: shadow?.bias,
        normalBias: shadow?.normalBias,
        autoUpdate: shadow?.autoUpdate,
        intensity: shadow?.intensity,
        extent: shadow?.extent,
        radius: shadow?.radius,
        blurSamples: shadow?.blurSamples,
        mapType: shadow?.mapType,
      },
    });
    this.position.y = 1;
  }

  /** Returns the world origin tracked by this light. */
  getWorldTargetPosition(out: Vector3): Vector3 {
    return out.set(0, 0, 0);
  }

  /** Returns the emitted parallel ray direction from the resolved world position. */
  override getWorldDirection(out: Vector3): Vector3 {
    return out
      .setFromMatrixPosition(resolveWorldTransform(this))
      .negate()
      .normalize();
  }

  /** Aims the orthographic shadow camera at the world origin, including directly overhead. */
  override computeShadowMatrix(out: Matrix4): Matrix4 {
    position.setFromMatrixPosition(resolveWorldTransform(this));
    if (Math.abs(position.y) > 0.99 * position.length()) up.set(0, 0, 1);
    else up.set(0, 1, 0);
    view.identity().lookAt(position, origin, up).setPosition(position).invert();
    const { extent, near, far } = this.shadow;
    return out
      .setOrthographic(-extent, extent, -extent, extent, near, far)
      .multiply(view);
  }
}
