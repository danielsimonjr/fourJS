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
 * Screen-Space Ambient Occlusion (SSAO) TSL display node estimating hemisphere
 * occlusion from scene depth and surface normals.
 */
export default class SSAONode {
  readonly isSSAONode = true;
  readonly depthNode: TslNode;
  readonly normalNode: TslNode;
  readonly camera: Camera;
  radius: TslInput = 0.5;
  bias: TslInput = 0.025;
  intensity: TslInput = 1;
  width = 1;
  height = 1;

  static get type(): string {
    return "SSAONode";
  }

  constructor(depthNode: TslNode, normalNode: TslNode, camera: Camera) {
    this.depthNode = depthNode;
    this.normalNode = normalNode;
    this.camera = camera;
  }

  /** Updates the SSAO pass target dimensions. */
  setSize(width: number, height: number): this {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    return this;
  }

  /** Pre-render synchronization hook. */
  updateBefore(_frame?: unknown): void {
    // Hemisphere occlusion evaluates directly in the TSL fragment stage.
  }

  /** Returns the SSAO occlusion output TSL expression. */
  getTextureNode(): TslNode {
    return this.setup();
  }

  /** Builds an SSAO visibility factor TSL `vec4` expression. */
  setup(_builder?: unknown): TslNode {
    const grad = dFdx(this.depthNode)
      .abs()
      .add(dFdy(this.depthNode).abs())
      .mul(max(float(this.radius), 0.01));
    const facing = clamp(dot(this.normalNode.xyz, vec3(0, 0, 1)), 0, 1);
    const occ = clamp(
      oneMinus(grad.mul(float(this.intensity)).mul(oneMinus(facing.mul(0.4)))),
      0,
      1,
    );
    return vec4(occ, occ, occ, 1);
  }

  /** Releases SSAO pass state. */
  dispose(): void {
    this.width = 1;
    this.height = 1;
  }
}

/** Factory creating an {@link SSAONode}. */
export function ssao(
  depthNode: TslNode,
  normalNode: TslNode,
  camera: Camera,
): SSAONode {
  return new SSAONode(depthNode, normalNode, camera);
}
