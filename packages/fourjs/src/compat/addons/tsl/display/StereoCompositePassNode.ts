/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import type { Camera } from "../../../cameras.js";
import type { Scene } from "../../../object3d.js";
import { mix, vec4, type TslNode } from "../../../tsl.js";

/**
 * Base stereoscopic composite pass TSL display node maintaining left/right eye
 * view parameters and stereo separation for derived anaglyph and parallax passes.
 */
export default class StereoCompositePassNode {
  readonly isStereoCompositePassNode = true;
  readonly scene: Scene;
  readonly camera: Camera;
  eyeSep = 0.064;
  width = 1;
  height = 1;
  leftOffsetX = -0.032;
  rightOffsetX = 0.032;

  static get type(): string {
    return "StereoCompositePassNode";
  }

  constructor(scene: Scene, camera: Camera) {
    this.scene = scene;
    this.camera = camera;
  }

  /** Updates stereoscopic eye camera offsets from the active camera. */
  updateStereoCamera(camera: Camera = this.camera): void {
    const half = this.eyeSep * 0.5;
    this.leftOffsetX = camera.position.x - half;
    this.rightOffsetX = camera.position.x + half;
  }

  /** Resizes internal stereo render dimensions. */
  setSize(width: number, height: number): this {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    return this;
  }

  /** Synchronizes stereo eye cameras prior to rendering. */
  updateBefore(_frame?: unknown): void {
    this.updateStereoCamera(this.camera);
  }

  /** Builds a blended stereo composite TSL `vec4` output expression. */
  setup(_builder?: unknown): TslNode {
    const left = vec4(1, 0, 0, 1);
    const right = vec4(0, 1, 1, 1);
    return mix(left, right, 0.5);
  }

  /** Releases stereo pass target dimensions. */
  dispose(): void {
    this.width = 1;
    this.height = 1;
  }
}
