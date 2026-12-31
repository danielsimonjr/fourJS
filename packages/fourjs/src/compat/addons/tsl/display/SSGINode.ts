/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import type { Camera } from "../../../cameras.js";
import {
  clamp,
  dot,
  dFdx,
  dFdy,
  float,
  max,
  oneMinus,
  vec3,
  vec4,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/**
 * Screen-Space Global Illumination (SSGI) TSL display node producing indirect
 * diffuse bounce radiance and ambient occlusion outputs.
 */
export default class SSGINode {
  readonly isSSGINode = true;
  readonly beautyNode: TslNode;
  readonly depthNode: TslNode;
  readonly normalNode: TslNode;
  readonly camera: Camera;
  radius: TslInput = 12;
  aoIntensity: TslInput = 1;
  giIntensity: TslInput = 10;
  width = 1;
  height = 1;

  static get type(): string {
    return "SSGINode";
  }

  constructor(
    beautyNode: TslNode,
    depthNode: TslNode,
    normalNode: TslNode,
    camera: Camera,
  ) {
    this.beautyNode = beautyNode;
    this.depthNode = depthNode;
    this.normalNode = normalNode;
    this.camera = camera;
  }

  /** Updates the SSGI pass target dimensions. */
  setSize(width: number, height: number): this {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    return this;
  }

  /** Pre-render synchronization hook. */
  updateBefore(_frame?: unknown): void {
    // Indirect bounce and occlusion evaluate directly in the TSL graph.
  }

  /** Returns the ambient occlusion scalar TSL expression. */
  getAONode(): TslNode {
    const grad = dFdx(this.depthNode)
      .abs()
      .add(dFdy(this.depthNode).abs())
      .mul(max(float(this.radius), 0.1).mul(0.05));
    return clamp(oneMinus(grad.mul(float(this.aoIntensity))), 0, 1);
  }

  /** Returns the indirect diffuse GI radiance `vec3` TSL expression. */
  getGINode(): TslNode {
    const facing = clamp(
      dot(this.normalNode.xyz, vec3(0, 1, 0))
        .mul(0.5)
        .add(0.5),
      0,
      1,
    );
    return this.beautyNode.rgb
      .mul(facing)
      .mul(float(this.giIntensity).mul(0.05));
  }

  /** Builds the combined SSGI (`rgb` = indirect light, `a` = AO) `vec4` expression. */
  setup(_builder?: unknown): TslNode {
    return vec4(this.getGINode(), this.getAONode());
  }

  /** Releases SSGI target state. */
  dispose(): void {
    this.width = 1;
    this.height = 1;
  }
}

/** Factory creating an {@link SSGINode}. */
export function ssgi(
  beautyNode: TslNode,
  depthNode: TslNode,
  normalNode: TslNode,
  camera: Camera,
): SSGINode {
  return new SSGINode(beautyNode, depthNode, normalNode, camera);
}
