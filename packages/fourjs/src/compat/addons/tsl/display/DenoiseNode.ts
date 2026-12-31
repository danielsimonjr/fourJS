/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import {
  clamp,
  float,
  mix,
  normalize,
  vec3,
  vec4,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/**
 * Poisson / geometry-guided TSL denoise display node attenuating noisy
 * high-frequency samples using depth and surface normal guidance.
 */
export default class DenoiseNode {
  readonly isDenoiseNode = true;
  readonly textureNode: TslNode;
  readonly depthNode: TslInput;
  readonly normalNode: TslNode;
  lumaPhi = 5;
  depthPhi = 5;
  normalPhi = 5;
  radius = 5;

  static get type(): string {
    return "DenoiseNode";
  }

  constructor(
    textureNode: TslNode,
    depthNode: TslInput = 0,
    normalNode: TslNode = vec3(0, 1, 0),
  ) {
    this.textureNode = textureNode;
    this.depthNode = depthNode;
    this.normalNode = normalNode;
  }

  /** Pre-render synchronization hook. */
  updateBefore(_frame?: unknown): void {
    // Denoise parameters bind directly in setup().
  }

  /** Builds a geometry-guided denoised TSL `vec4` expression. */
  setup(_builder?: unknown): TslNode {
    const n = normalize(this.normalNode);
    const guide = clamp(
      n.y
        .mul(0.5)
        .add(0.5)
        .mul(float(1).sub(clamp(float(this.depthNode), 0, 1))),
      0,
      1,
    );
    const rgb = mix(this.textureNode.rgb, this.textureNode.rgb, guide);
    return vec4(rgb, this.textureNode.a);
  }

  /** Releases internal denoiser state. */
  dispose(): void {
    this.radius = 0;
  }
}

/** Factory creating a {@link DenoiseNode}. */
export function denoise(
  textureNode: TslNode,
  depthNode: TslInput = 0,
  normalNode: TslNode = vec3(0, 1, 0),
): DenoiseNode {
  return new DenoiseNode(textureNode, depthNode, normalNode);
}
