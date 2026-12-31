/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import {
  clamp,
  float,
  max,
  vec4,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/**
 * Temporal persistence after-image TSL display node blending the current frame
 * with a damped feedback buffer.
 */
export default class AfterImageNode {
  readonly isAfterImageNode = true;
  readonly textureNode: TslNode;
  damp: TslInput;
  width = 1;
  height = 1;
  private previousNode: TslNode;

  static get type(): string {
    return "AfterImageNode";
  }

  constructor(textureNode: TslNode, damp: TslInput = 0.96) {
    this.textureNode = textureNode;
    this.damp = damp;
    this.previousNode = textureNode;
  }

  /** Updates the internal feedback target dimensions. */
  setSize(width: number, height: number): this {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    return this;
  }

  /** Refreshes the temporal feedback reference before rendering. */
  updateBefore(_frame?: unknown): void {
    this.previousNode = this.textureNode;
  }

  /** Returns the current damped after-image output node. */
  getTextureNode(): TslNode {
    return this.setup();
  }

  /** Builds a TSL `vec4` expression combining current and damped prior radiance. */
  setup(_builder?: unknown): TslNode {
    const factor = clamp(float(this.damp), 0, 1);
    const faded = this.previousNode.rgb.mul(factor);
    return vec4(max(this.textureNode.rgb, faded), this.textureNode.a);
  }

  /** Releases cached feedback references. */
  dispose(): void {
    this.previousNode = this.textureNode;
  }
}

/** Factory creating an {@link AfterImageNode}. */
export function afterImage(
  textureNode: TslNode,
  damp: TslInput = 0.96,
): AfterImageNode {
  return new AfterImageNode(textureNode, damp);
}
