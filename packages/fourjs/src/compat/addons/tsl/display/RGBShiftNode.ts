/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import {
  cos,
  float,
  saturate,
  sin,
  vec3,
  vec4,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/**
 * Directional RGB channel-shift TSL display node displacing red and blue
 * channels along {@link RGBShiftNode.angle} by {@link RGBShiftNode.amount}.
 */
export default class RGBShiftNode {
  readonly isRGBShiftNode = true;
  readonly textureNode: TslNode;
  amount: TslInput;
  angle: TslInput;

  static get type(): string {
    return "RGBShiftNode";
  }

  constructor(
    textureNode: TslNode,
    amount: TslInput = 0.005,
    angle: TslInput = 0,
  ) {
    this.textureNode = textureNode;
    this.amount = amount;
    this.angle = angle;
  }

  /** Builds a directional RGB-shifted TSL `vec4` expression. */
  setup(_builder?: unknown): TslNode {
    const dx = cos(float(this.angle)).mul(float(this.amount));
    const dy = sin(float(this.angle)).mul(float(this.amount));
    const rgb = this.textureNode.rgb;
    const shifted = saturate(vec3(rgb.r.add(dx), rgb.g, rgb.b.sub(dy)));
    return vec4(shifted, this.textureNode.a);
  }
}

/** Factory creating an {@link RGBShiftNode}. */
export function rgbShift(
  textureNode: TslNode,
  amount: TslInput = 0.005,
  angle: TslInput = 0,
): RGBShiftNode {
  return new RGBShiftNode(textureNode, amount, angle);
}
