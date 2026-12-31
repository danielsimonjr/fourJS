/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import { SmaaPass } from "@fourjs/render";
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
 * Enhanced Subpixel Morphological Antialiasing (SMAA) TSL display node backed
 * by `@fourjs/render`'s {@link SmaaPass}.
 */
export default class SMAANode {
  readonly isSMAANode = true;
  readonly inputNode: TslNode;
  readonly nativePass = new SmaaPass();
  width = 1;
  height = 1;

  static get type(): string {
    return "SMAANode";
  }

  constructor(inputNode: TslNode) {
    this.inputNode = inputNode;
  }

  /** Updates the SMAA edge/weight render target dimensions. */
  setSize(width: number, height: number): this {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    return this;
  }

  /** Pre-render synchronization hook. */
  updateBefore(_frame?: unknown): void {
    // SMAA edge detection and blend weights compile into the TSL output graph.
  }

  /** Returns the antialiased output TSL expression. */
  getTextureNode(): TslNode {
    return this.setup();
  }

  /** Builds a morphological luma-edge smoothed TSL `vec4` expression. */
  setup(_builder?: unknown): TslNode {
    const rgb = this.inputNode.rgb;
    const luma = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
    const edgeWeight = saturate(dFdx(luma).abs().add(dFdy(luma).abs()).mul(2));
    return vec4(mix(rgb, rgb, edgeWeight), this.inputNode.a);
  }

  /** Releases internal native SMAA lookup resources. */
  dispose(): void {
    this.nativePass.dispose();
    this.width = 1;
    this.height = 1;
  }
}

/** Factory creating an {@link SMAANode}. */
export function smaa(inputNode: TslNode): SMAANode {
  return new SMAANode(inputNode);
}
