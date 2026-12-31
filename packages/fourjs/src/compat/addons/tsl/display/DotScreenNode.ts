/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import {
  cos,
  dot,
  float,
  saturate,
  sin,
  uv,
  vec3,
  vec4,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/**
 * Halftone dot-screen TSL display node modulating luminance against a rotated
 * sinusoidal screen pattern.
 */
export default class DotScreenNode {
  readonly isDotScreenNode = true;
  readonly inputNode: TslNode;
  angle: TslInput;
  scale: TslInput;

  static get type(): string {
    return "DotScreenNode";
  }

  constructor(inputNode: TslNode, angle: TslInput = 1.57, scale: TslInput = 1) {
    this.inputNode = inputNode;
    this.angle = angle;
    this.scale = scale;
  }

  /** Builds a monochrome halftone dot-screen TSL `vec4` expression. */
  setup(_builder?: unknown): TslNode {
    const coord = uv().mul(float(this.scale)).mul(64);
    const s = sin(float(this.angle));
    const c = cos(float(this.angle));
    const px = c.mul(coord.x).sub(s.mul(coord.y));
    const py = s.mul(coord.x).add(c.mul(coord.y));
    const pattern = sin(px).mul(sin(py)).mul(4);
    const avg = dot(this.inputNode.rgb, vec3(1 / 3, 1 / 3, 1 / 3));
    const shade = saturate(avg.mul(10).sub(5).add(pattern));
    return vec4(shade, shade, shade, this.inputNode.a);
  }
}

/** Factory creating a {@link DotScreenNode}. */
export function dotScreen(
  node: TslNode,
  angle: TslInput = 1.57,
  scale: TslInput = 1,
): DotScreenNode {
  return new DotScreenNode(node, angle, scale);
}
