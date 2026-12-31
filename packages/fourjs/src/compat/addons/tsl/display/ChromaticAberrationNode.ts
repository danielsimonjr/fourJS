/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import {
  float,
  length,
  mix,
  saturate,
  uv,
  vec2,
  vec3,
  vec4,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/**
 * Radial chromatic aberration TSL display node introducing RGB fringe
 * dispersion proportional to distance from {@link ChromaticAberrationNode.centerNode}.
 */
export default class ChromaticAberrationNode {
  readonly isChromaticAberrationNode = true;
  readonly textureNode: TslNode;
  readonly strengthNode: TslInput;
  readonly centerNode: TslNode;
  readonly scaleNode: TslInput;

  static get type(): string {
    return "ChromaticAberrationNode";
  }

  constructor(
    textureNode: TslNode,
    strengthNode: TslInput = 1,
    centerNode: TslNode = vec2(0.5, 0.5),
    scaleNode: TslInput = 1.1,
  ) {
    this.textureNode = textureNode;
    this.strengthNode = strengthNode;
    this.centerNode = centerNode;
    this.scaleNode = scaleNode;
  }

  /** Builds a TSL `vec4` color with radial chromatic fringe modulation. */
  setup(_builder?: unknown): TslNode {
    const radial = length(uv().sub(this.centerNode));
    const fringe = saturate(
      radial.mul(float(this.strengthNode)).mul(float(this.scaleNode)).mul(0.05),
    );
    const rgb = this.textureNode.rgb;
    const shifted = vec3(
      mix(rgb.r, rgb.r.add(fringe), fringe),
      rgb.g,
      mix(rgb.b, rgb.b.sub(fringe), fringe),
    );
    return vec4(saturate(shifted), this.textureNode.a);
  }
}

/** Factory creating a {@link ChromaticAberrationNode}. */
export function chromaticAberration(
  node: TslNode,
  strength: TslInput = 1,
  center: TslNode = vec2(0.5, 0.5),
  scale: TslInput = 1.1,
): ChromaticAberrationNode {
  return new ChromaticAberrationNode(node, strength, center, scale);
}
