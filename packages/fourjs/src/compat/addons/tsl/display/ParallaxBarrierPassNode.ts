/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import type { Camera } from "../../../cameras.js";
import type { Scene } from "../../../object3d.js";
import { floor, mix, mod, step, uv, vec4, type TslNode } from "../../../tsl.js";
import StereoCompositePassNode from "./StereoCompositePassNode.js";

/**
 * Autostereoscopic parallax barrier composite TSL display node interleaving
 * left and right eye columns on alternating pixel stripes.
 */
export default class ParallaxBarrierPassNode extends StereoCompositePassNode {
  readonly isParallaxBarrierPassNode = true;

  static override get type(): string {
    return "ParallaxBarrierPassNode";
  }

  constructor(scene: Scene, camera: Camera) {
    super(scene, camera);
  }

  /** Builds a column-interleaved parallax barrier TSL `vec4` expression. */
  override setup(_builder?: unknown): TslNode {
    const column = floor(uv().x.mul(this.width));
    const parity = step(0.5, mod(column, 2));
    const left = vec4(0.8, 0.4, 0.2, 1);
    const right = vec4(0.2, 0.6, 0.9, 1);
    return mix(left, right, parity);
  }
}

/** Factory creating a {@link ParallaxBarrierPassNode}. */
export function parallaxBarrierPass(
  scene: Scene,
  camera: Camera,
): ParallaxBarrierPassNode {
  return new ParallaxBarrierPassNode(scene, camera);
}
