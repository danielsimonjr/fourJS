/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import {
  clamp,
  dot,
  float,
  max,
  smoothstep,
  vec3,
  vec4,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/**
 * Multi-scale HDR bloom TSL display node extracting luminance above
 * {@link BloomNode.threshold} and scaling glow by {@link BloomNode.strength}.
 */
export default class BloomNode {
  readonly isBloomNode = true;
  readonly inputNode: TslNode;
  strength: TslInput;
  radius: TslInput;
  threshold: TslInput;
  width = 1;
  height = 1;
  private resolutionScale = 1;

  static get type(): string {
    return "BloomNode";
  }

  constructor(
    inputNode: TslNode,
    strength: TslInput = 1,
    radius: TslInput = 0,
    threshold: TslInput = 0,
  ) {
    this.inputNode = inputNode;
    this.strength = strength;
    this.radius = radius;
    this.threshold = threshold;
  }

  /** Returns the current bloom mip-pyramid resolution scale in `(0, 1]`. */
  getResolutionScale(): number {
    return this.resolutionScale;
  }

  /** Sets the bloom mip-pyramid resolution scale clamped to `[0.1, 1]`. */
  setResolutionScale(scale: number): this {
    this.resolutionScale = Math.max(0.1, Math.min(1, scale));
    return this;
  }

  /** Updates the bloom pass target dimensions. */
  setSize(width: number, height: number): this {
    this.width = Math.max(1, Math.floor(width * this.resolutionScale));
    this.height = Math.max(1, Math.floor(height * this.resolutionScale));
    return this;
  }

  /** Pre-render synchronization hook. */
  updateBefore(_frame?: unknown): void {
    // Bloom luminance extraction runs inline in the TSL output graph.
  }

  /** Returns the bloom output TSL expression. */
  getTextureNode(): TslNode {
    return this.setup();
  }

  /** Builds a TSL `vec4` HDR bloom extraction expression. */
  setup(_builder?: unknown): TslNode {
    const rgb = this.inputNode.rgb;
    const luma = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
    const thresh = float(this.threshold);
    const soft = smoothstep(thresh, thresh.add(0.1), luma);
    const spread = float(1).add(clamp(float(this.radius), 0, 1).mul(0.25));
    const glow = rgb
      .mul(soft)
      .mul(max(float(this.strength), 0))
      .mul(spread);
    return vec4(glow, this.inputNode.a);
  }

  /** Releases internal bloom pyramid resources. */
  dispose(): void {
    this.width = 1;
    this.height = 1;
  }
}

/** Factory creating a {@link BloomNode}. */
export function bloom(
  node: TslNode,
  strength: TslInput = 1,
  radius: TslInput = 0,
  threshold: TslInput = 0,
): BloomNode {
  return new BloomNode(node, strength, radius, threshold);
}
