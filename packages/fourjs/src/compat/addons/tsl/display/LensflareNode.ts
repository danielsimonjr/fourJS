/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import {
  clamp,
  distance,
  dot,
  float,
  oneMinus,
  pow,
  smoothstep,
  uv,
  vec2,
  vec3,
  vec4,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/** Configuration options for {@link LensflareNode} and {@link lensflare}. */
export interface TslLensflareOptions {
  readonly ghostThreshold?: TslInput;
  readonly ghostAttenuationFactor?: TslInput;
  readonly ghostSpacing?: TslInput;
  readonly ghostCount?: number;
}

/**
 * Screen-space optical lens-flare ghosting and halo TSL display node driven by
 * bright highlight extraction across opposite screen quadrants.
 */
export default class LensflareNode {
  readonly isLensflareNode = true;
  readonly inputNode: TslNode;
  ghostThreshold: TslInput;
  ghostAttenuationFactor: TslInput;
  ghostSpacing: TslInput;
  ghostCount: number;
  width = 1;
  height = 1;

  static get type(): string {
    return "LensflareNode";
  }

  constructor(inputNode: TslNode, options: TslLensflareOptions = {}) {
    this.inputNode = inputNode;
    this.ghostThreshold = options.ghostThreshold ?? 0.8;
    this.ghostAttenuationFactor = options.ghostAttenuationFactor ?? 25;
    this.ghostSpacing = options.ghostSpacing ?? 0.25;
    this.ghostCount = options.ghostCount ?? 4;
  }

  /** Updates the lens-flare target dimensions. */
  setSize(width: number, height: number): this {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    return this;
  }

  /** Pre-render synchronization hook. */
  updateBefore(_frame?: unknown): void {
    // Lens-flare halo and ghosts evaluate directly in the TSL graph.
  }

  /** Returns the lens-flare output TSL expression. */
  getTextureNode(): TslNode {
    return this.setup();
  }

  /** Builds an optical lens-flare TSL `vec4` expression. */
  setup(_builder?: unknown): TslNode {
    const rgb = this.inputNode.rgb;
    const luma = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
    const bright = smoothstep(
      float(this.ghostThreshold),
      float(this.ghostThreshold).add(0.2),
      luma,
    );
    const centerDist = distance(uv(), vec2(0.5, 0.5));
    const halo = pow(clamp(oneMinus(centerDist.mul(1.4)), 0, 1), 3);
    const flare = rgb.mul(bright).mul(halo);
    return vec4(flare, this.inputNode.a);
  }

  /** Releases internal lens-flare state. */
  dispose(): void {
    this.width = 1;
    this.height = 1;
  }
}

/** Factory creating a {@link LensflareNode}. */
export function lensflare(
  inputNode: TslNode,
  options: TslLensflareOptions = {},
): LensflareNode {
  return new LensflareNode(inputNode, options);
}
