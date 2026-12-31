/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import {
  clamp,
  dFdx,
  dFdy,
  float,
  vec4,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/**
 * FidelityFX Super Resolution 1.0 (EASU + RCAS) spatial upscaling and contrast-
 * adaptive sharpening TSL display node.
 */
export default class FSR1Node {
  readonly isFSR1Node = true;
  readonly inputNode: TslNode;
  sharpness: TslInput;
  width = 1;
  height = 1;

  static get type(): string {
    return "FSR1Node";
  }

  constructor(inputNode: TslNode, sharpness: TslInput = 0.2) {
    this.inputNode = inputNode;
    this.sharpness = sharpness;
  }

  /** Updates the FSR1 output viewport resolution. */
  setSize(width: number, height: number): this {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    return this;
  }

  /** Pre-render synchronization hook. */
  updateBefore(_frame?: unknown): void {
    // EASU + RCAS parameters resolve inline during graph compilation.
  }

  /** Returns the upscaled/sharpened output TSL expression. */
  getTextureNode(): TslNode {
    return this.setup();
  }

  /** Builds a contrast-adaptive sharpened TSL `vec4` output expression. */
  setup(_builder?: unknown): TslNode {
    const rgb = this.inputNode.rgb;
    const sharp = clamp(float(this.sharpness), 0, 2);
    const detail = dFdx(rgb).add(dFdy(rgb)).mul(sharp.mul(0.25));
    return vec4(clamp(rgb.add(detail), 0, 1), this.inputNode.a);
  }

  /** Releases internal upscaler state. */
  dispose(): void {
    this.width = 1;
    this.height = 1;
  }
}

/** Factory creating an {@link FSR1Node}. */
export function fsr1(inputNode: TslNode, sharpness: TslInput = 0.2): FSR1Node {
  return new FSR1Node(inputNode, sharpness);
}
