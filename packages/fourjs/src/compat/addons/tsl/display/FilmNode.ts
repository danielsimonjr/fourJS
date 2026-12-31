/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import {
  float,
  fract,
  saturate,
  sin,
  uv,
  vec2,
  vec3,
  vec4,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/**
 * Analog photographic film-grain TSL display node adding deterministic screen-
 * space grain controlled by {@link FilmNode.intensityNode}.
 */
export default class FilmNode {
  readonly isFilmNode = true;
  readonly inputNode: TslNode;
  readonly intensityNode: TslInput;

  static get type(): string {
    return "FilmNode";
  }

  constructor(inputNode: TslNode, intensityNode: TslInput = 0.5) {
    this.inputNode = inputNode;
    this.intensityNode = intensityNode;
  }

  /** Builds a film-grain composited TSL `vec4` expression. */
  setup(_builder?: unknown): TslNode {
    const noise = fract(sin(uv().dot(vec2(12.9898, 78.233))).mul(43758.5453))
      .sub(0.5)
      .mul(float(this.intensityNode));
    const grained = saturate(this.inputNode.rgb.add(vec3(noise, noise, noise)));
    return vec4(grained, this.inputNode.a);
  }
}

/** Factory creating a {@link FilmNode}. */
export function film(inputNode: TslNode, intensity: TslInput = 0.5): FilmNode {
  return new FilmNode(inputNode, intensity);
}
