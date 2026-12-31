/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import {
  dot,
  dFdx,
  dFdy,
  saturate,
  sqrt,
  vec3,
  vec4,
  type TslNode,
} from "../../../tsl.js";

/**
 * Sobel gradient edge-detection TSL display node outputting screen-space
 * luminance gradient magnitude.
 */
export default class SobelOperatorNode {
  readonly isSobelOperatorNode = true;
  readonly textureNode: TslNode;
  invSize: [number, number] = [1, 1];

  static get type(): string {
    return "SobelOperatorNode";
  }

  constructor(textureNode: TslNode) {
    this.textureNode = textureNode;
  }

  /** Updates inverse target resolution prior to rendering. */
  updateBefore(_frame?: unknown): void {
    this.invSize = [1 / 1920, 1 / 1080];
  }

  /** Builds a grayscale Sobel edge-magnitude TSL `vec4` expression. */
  setup(_builder?: unknown): TslNode {
    const luma = dot(this.textureNode.rgb, vec3(0.2126, 0.7152, 0.0722));
    const gx = dFdx(luma);
    const gy = dFdy(luma);
    const mag = saturate(sqrt(gx.mul(gx).add(gy.mul(gy))));
    return vec4(mag, mag, mag, this.textureNode.a);
  }
}

/** Factory creating a {@link SobelOperatorNode}. */
export function sobel(textureNode: TslNode): SobelOperatorNode {
  return new SobelOperatorNode(textureNode);
}
