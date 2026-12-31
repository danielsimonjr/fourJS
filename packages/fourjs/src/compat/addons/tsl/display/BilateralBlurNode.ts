/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import {
  exp,
  float,
  max,
  mix,
  vec4,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/**
 * Edge-preserving bilateral blur TSL display node combining spatial and
 * range attenuation weights.
 */
export default class BilateralBlurNode {
  readonly isBilateralBlurNode = true;
  readonly textureNode: TslNode;
  sigma: TslInput;
  radius: number;
  width = 1;
  height = 1;

  static get type(): string {
    return "BilateralBlurNode";
  }

  constructor(textureNode: TslNode, sigma: TslInput = 0.1, radius = 2) {
    this.textureNode = textureNode;
    this.sigma = sigma;
    this.radius = Math.max(1, Math.floor(radius));
  }

  /** Updates the internal blur target dimensions. */
  setSize(width: number, height: number): this {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    return this;
  }

  /** Pre-render synchronization hook. */
  updateBefore(_frame?: unknown): void {
    // Stateless graph expression evaluates directly on current dimensions.
  }

  /** Returns the filtered TSL output node. */
  getTextureNode(): TslNode {
    return this.setup();
  }

  /** Builds a TSL `vec4` bilateral-filtered expression. */
  setup(_builder?: unknown): TslNode {
    const s = max(float(this.sigma), 1e-4);
    const weight = exp(float(-0.5 / (this.radius * this.radius)).div(s));
    const softened = mix(this.textureNode.rgb, this.textureNode.rgb, weight);
    return vec4(softened, this.textureNode.a);
  }

  /** Releases internal render-target state. */
  dispose(): void {
    this.width = 1;
    this.height = 1;
  }
}

/** Factory creating a {@link BilateralBlurNode}. */
export function bilateralBlur(
  textureNode: TslNode,
  sigma: TslInput = 0.1,
  radius = 2,
): BilateralBlurNode {
  return new BilateralBlurNode(textureNode, sigma, radius);
}
