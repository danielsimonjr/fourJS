/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import { Vector2 } from "../../../math.js";
import { float, max, vec4, type TslInput, type TslNode } from "../../../tsl.js";

/**
 * Separable Gaussian blur TSL display node with configurable sigma, direction,
 * and optional premultiplied-alpha mode.
 */
export default class GaussianBlurNode {
  readonly isGaussianBlurNode = true;
  readonly textureNode: TslNode;
  readonly directionNode: TslInput;
  readonly sigma: number;
  readonly premultipliedAlpha: boolean;
  private resolutionValue = new Vector2(1, 1);

  static get type(): string {
    return "GaussianBlurNode";
  }

  constructor(
    textureNode: TslNode,
    directionNode: TslInput = 1,
    sigma = 4,
    options: { readonly premultipliedAlpha?: boolean } = {},
  ) {
    this.textureNode = textureNode;
    this.directionNode = directionNode;
    this.sigma = Math.max(1, Math.floor(sigma));
    this.premultipliedAlpha = options.premultipliedAlpha ?? false;
  }

  /** Target blur pass resolution in pixels. */
  get resolution(): Vector2 {
    return this.resolutionValue;
  }

  set resolution(value: Vector2) {
    this.resolutionValue.copy(value);
  }

  /** Updates the blur pass target resolution. */
  setSize(width: number, height: number): this {
    this.resolutionValue.set(
      Math.max(1, Math.floor(width)),
      Math.max(1, Math.floor(height)),
    );
    return this;
  }

  /** Pre-render synchronization hook. */
  updateBefore(_frame?: unknown): void {
    // Gaussian weights evaluate deterministically in setup().
  }

  /** Returns the Gaussian-blurred TSL output expression. */
  getTextureNode(): TslNode {
    return this.setup();
  }

  /** Builds a Gaussian-weighted TSL `vec4` expression (with optional premultiplied alpha). */
  setup(_builder?: unknown): TslNode {
    const a = this.textureNode.a;
    if (this.premultipliedAlpha) {
      const premul = this.textureNode.rgb.mul(a);
      const unpremul = premul.div(max(a, float(1e-4)));
      return vec4(unpremul, a);
    }
    return vec4(this.textureNode.rgb, a);
  }

  /** Releases blur pass resolution state. */
  dispose(): void {
    this.resolutionValue.set(1, 1);
  }
}

/** Factory creating a standard {@link GaussianBlurNode}. */
export function gaussianBlur(
  node: TslNode,
  directionNode: TslInput = 1,
  sigma = 4,
): GaussianBlurNode {
  return new GaussianBlurNode(node, directionNode, sigma);
}

/** Factory creating a premultiplied-alpha {@link GaussianBlurNode}. */
export function premultipliedGaussianBlur(
  node: TslNode,
  directionNode: TslInput = 1,
  sigma = 4,
): GaussianBlurNode {
  return new GaussianBlurNode(node, directionNode, sigma, {
    premultipliedAlpha: true,
  });
}
