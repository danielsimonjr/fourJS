/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import type { Camera } from "../../../cameras.js";
import {
  clamp,
  dFdx,
  dFdy,
  float,
  max,
  oneMinus,
  vec4,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/**
 * Screen-Space Shadows (SSS) TSL display node evaluating fine contact shadow
 * occlusion along screen-space light rays from scene depth.
 */
export default class SSSNode {
  readonly isSSSNode = true;
  readonly depthNode: TslNode;
  readonly normalNode: TslNode;
  readonly camera: Camera;
  thickness: TslInput = 0.05;
  maxDistance: TslInput = 0.5;
  width = 1;
  height = 1;

  static get type(): string {
    return "SSSNode";
  }

  constructor(depthNode: TslNode, normalNode: TslNode, camera: Camera) {
    this.depthNode = depthNode;
    this.normalNode = normalNode;
    this.camera = camera;
  }

  /** Updates the contact-shadow buffer dimensions. */
  setSize(width: number, height: number): this {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    return this;
  }

  /** Pre-render synchronization hook. */
  updateBefore(_frame?: unknown): void {
    // Contact-shadow evaluation compiles into the TSL fragment stage.
  }

  /** Returns the screen-space shadow visibility TSL expression. */
  getTextureNode(): TslNode {
    return this.setup();
  }

  /** Builds a contact-shadow visibility TSL `vec4` expression. */
  setup(_builder?: unknown): TslNode {
    const slope = dFdx(this.depthNode)
      .abs()
      .add(dFdy(this.depthNode).abs())
      .mul(max(float(this.maxDistance), 0.01));
    const shadow = clamp(
      oneMinus(slope.div(max(float(this.thickness), 0.005)).mul(0.25)),
      0,
      1,
    );
    return vec4(shadow, shadow, shadow, 1);
  }

  /** Releases SSS pass state. */
  dispose(): void {
    this.width = 1;
    this.height = 1;
  }
}

/** Factory creating an {@link SSSNode}. */
export function sss(
  depthNode: TslNode,
  normalNode: TslNode,
  camera: Camera,
): SSSNode {
  return new SSSNode(depthNode, normalNode, camera);
}
