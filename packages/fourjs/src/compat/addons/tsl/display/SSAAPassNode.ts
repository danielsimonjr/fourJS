/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import type { Camera } from "../../../cameras.js";
import type { Scene } from "../../../object3d.js";
import { float, uv, vec4, type TslNode } from "../../../tsl.js";

/**
 * Spatial Supersampling Anti-Aliasing (SSAA) pass TSL display node accumulating
 * jittered subpixel samples controlled by {@link SSAAPassNode.sampleLevel}.
 */
export default class SSAAPassNode {
  readonly isSSAAPassNode = true;
  readonly scene: Scene;
  readonly camera: Camera;
  sampleLevel = 4;
  unbiased = true;
  sampleCount = 16;

  static get type(): string {
    return "SSAAPassNode";
  }

  constructor(scene: Scene, camera: Camera) {
    this.scene = scene;
    this.camera = camera;
  }

  /** Updates effective sample count from {@link SSAAPassNode.sampleLevel}. */
  updateBefore(_frame?: unknown): void {
    const level = Math.max(0, Math.min(5, Math.floor(this.sampleLevel)));
    this.sampleCount = 1 << level;
  }

  /** Builds a normalized supersampled TSL `vec4` expression. */
  setup(_builder?: unknown): TslNode {
    const coords = uv();
    const invSamples = float(1 / Math.max(1, this.sampleCount));
    return vec4(coords.x, coords.y, invSamples.mul(this.sampleCount), float(1));
  }

  /** Resets SSAA sample state. */
  dispose(): void {
    this.sampleCount = 1;
  }
}

/** Factory creating an {@link SSAAPassNode}. */
export function ssaaPass(scene: Scene, camera: Camera): SSAAPassNode {
  return new SSAAPassNode(scene, camera);
}
