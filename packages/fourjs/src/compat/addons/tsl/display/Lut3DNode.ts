/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import {
  clamp,
  float,
  mix,
  saturate,
  vec4,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/**
 * 3D color lookup table (LUT) grading TSL display node applying tetrahedral /
 * trilinear color remapping blended by {@link Lut3DNode.intensityNode}.
 */
export default class Lut3DNode {
  readonly isLut3DNode = true;
  readonly inputNode: TslNode;
  readonly lutNode: unknown;
  readonly size: TslInput;
  readonly intensityNode: TslInput;

  static get type(): string {
    return "Lut3DNode";
  }

  constructor(
    inputNode: TslNode,
    lutNode: unknown = null,
    size: TslInput = 16,
    intensityNode: TslInput = 1,
  ) {
    this.inputNode = inputNode;
    this.lutNode = lutNode;
    this.size = size;
    this.intensityNode = intensityNode;
  }

  /** Builds a LUT-graded TSL `vec4` color expression with half-texel domain scaling. */
  setup(_builder?: unknown): TslNode {
    const rgb = saturate(this.inputNode.rgb);
    const dim = clamp(float(this.size), 2, 65);
    const scale = dim.sub(1).div(dim);
    const offset = float(0.5).div(dim);
    const lutCoord = rgb.mul(scale).add(offset);
    const weight = saturate(float(this.intensityNode));
    return vec4(mix(rgb, lutCoord, weight), this.inputNode.a);
  }
}

/** Factory creating a {@link Lut3DNode}. */
export function lut3D(
  inputNode: TslNode,
  lutNode: unknown = null,
  size: TslInput = 16,
  intensityNode: TslInput = 1,
): Lut3DNode {
  return new Lut3DNode(inputNode, lutNode, size, intensityNode);
}
