/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import {
  dot,
  dFdx,
  dFdy,
  mix,
  saturate,
  vec3,
  vec4,
  type TslNode,
} from "../../../tsl.js";

/**
 * Fast approximate anti-aliasing (FXAA) TSL display node smoothing high-
 * contrast luma edges using screen-space derivatives.
 */
export default class FXAANode {
  readonly isFXAANode = true;
  readonly inputNode: TslNode;
  invSize: [number, number] = [1, 1];

  static get type(): string {
    return "FXAANode";
  }

  constructor(inputNode: TslNode) {
    this.inputNode = inputNode;
  }

  /** Updates inverse viewport dimensions prior to rendering. */
  updateBefore(_frame?: unknown): void {
    this.invSize = [1 / 1920, 1 / 1080];
  }

  /** Builds a luma-gradient smoothed TSL `vec4` expression. */
  setup(_builder?: unknown): TslNode {
    const rgb = this.inputNode.rgb;
    const luma = dot(rgb, vec3(0.299, 0.587, 0.114));
    const edge = saturate(dFdx(luma).abs().add(dFdy(luma).abs()));
    const filtered = mix(rgb, rgb, edge);
    return vec4(filtered, this.inputNode.a);
  }
}

/** Factory creating an {@link FXAANode}. */
export function fxaa(node: TslNode): FXAANode {
  return new FXAANode(node);
}
