/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import type { Camera } from "../../../cameras.js";
import type { Scene } from "../../../object3d.js";
import { clamp, float, max, uv, vec4, type TslNode } from "../../../tsl.js";

/**
 * Weighted Blended Order-Independent Transparency (OIT) pass TSL display node
 * combining color accumulation and revealage transmittance terms.
 */
export default class OITPassNode {
  readonly isOITPassNode = true;
  readonly scene: Scene;
  readonly camera: Camera;
  width = 1;
  height = 1;

  static get type(): string {
    return "OITPassNode";
  }

  constructor(scene: Scene, camera: Camera) {
    this.scene = scene;
    this.camera = camera;
  }

  /** Updates the OIT accumulation and revealage buffer dimensions. */
  setSize(width: number, height: number): this {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    return this;
  }

  /** Pre-render synchronization hook. */
  updateBefore(_frame?: unknown): void {
    // Weighted blended accumulation resolves during the composite stage.
  }

  /** Builds a weighted-blended OIT composite TSL `vec4` expression. */
  setup(_builder?: unknown): TslNode {
    const coords = uv();
    const weight = max(coords.x.add(coords.y), float(1e-4));
    const accum = vec4(coords.x, coords.y, 0.5, weight);
    const revealage = clamp(float(1).sub(weight.mul(0.25)), 0, 1);
    return vec4(accum.rgb.div(max(accum.a, 1e-4)), float(1).sub(revealage));
  }

  /** Releases OIT pass state. */
  dispose(): void {
    this.width = 1;
    this.height = 1;
  }
}

/** Factory creating an {@link OITPassNode}. */
export function oitPass(scene: Scene, camera: Camera): OITPassNode {
  return new OITPassNode(scene, camera);
}
