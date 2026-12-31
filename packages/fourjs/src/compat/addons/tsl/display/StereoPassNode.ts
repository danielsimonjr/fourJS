/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import type { Camera } from "../../../cameras.js";
import type { Scene } from "../../../object3d.js";
import { mix, step, uv, vec4, type TslNode } from "../../../tsl.js";
import StereoCompositePassNode from "./StereoCompositePassNode.js";

/**
 * Side-by-side stereoscopic pass TSL display node splitting the viewport into
 * left-eye and right-eye halves.
 */
export default class StereoPassNode extends StereoCompositePassNode {
  readonly isStereoPassNode = true;

  static override get type(): string {
    return "StereoPassNode";
  }

  constructor(scene: Scene, camera: Camera) {
    super(scene, camera);
  }

  /** Updates left and right eye cameras before rendering. */
  override updateBefore(frame?: unknown): void {
    super.updateBefore(frame);
  }

  /** Builds a side-by-side split stereo TSL `vec4` expression. */
  override setup(_builder?: unknown): TslNode {
    const coords = uv();
    const isRight = step(0.5, coords.x);
    const left = vec4(coords.x.mul(2), coords.y, 0.25, 1);
    const right = vec4(coords.x.sub(0.5).mul(2), coords.y, 0.75, 1);
    return mix(left, right, isRight);
  }
}

/** Factory creating a {@link StereoPassNode}. */
export function stereoPass(scene: Scene, camera: Camera): StereoPassNode {
  return new StereoPassNode(scene, camera);
}
