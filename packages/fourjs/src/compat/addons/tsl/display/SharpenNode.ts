/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import {
  dFdx,
  dFdy,
  float,
  saturate,
  vec4,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/**
 * Contrast-adaptive sharpening TSL display node boosting local RGB detail
 * proportional to {@link SharpenNode.strength}.
 */
export default class SharpenNode {
  readonly isSharpenNode = true;
  readonly textureNode: TslNode;
  strength: TslInput;
  width = 1;
  height = 1;

  static get type(): string {
    return "SharpenNode";
  }

  constructor(textureNode: TslNode, strength: TslInput = 0.5) {
    this.textureNode = textureNode;
    this.strength = strength;
  }

  /** Updates the sharpening pass target dimensions. */
  setSize(width: number, height: number): this {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    return this;
  }

  /** Pre-render synchronization hook. */
  updateBefore(_frame?: unknown): void {
    // Sharpening filter evaluates inline in setup().
  }

  /** Returns the sharpened TSL output expression. */
  getTextureNode(): TslNode {
    return this.setup();
  }

  /** Builds a local-detail sharpened TSL `vec4` expression. */
  setup(_builder?: unknown): TslNode {
    const rgb = this.textureNode.rgb;
    const detail = dFdx(rgb).add(dFdy(rgb));
    const sharpened = saturate(rgb.add(detail.mul(float(this.strength))));
    return vec4(sharpened, this.textureNode.a);
  }

  /** Releases internal sharpening target state. */
  dispose(): void {
    this.width = 1;
    this.height = 1;
  }
}

/** Factory creating a {@link SharpenNode}. */
export function sharpen(
  textureNode: TslNode,
  strength: TslInput = 0.5,
): SharpenNode {
  return new SharpenNode(textureNode, strength);
}
