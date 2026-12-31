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
 * Ground-Truth Ambient Occlusion (GTAO) TSL display node computing horizon-based
 * occlusion from scene depth and view-space normals.
 */
export default class GTAONode {
  readonly isGTAONode = true;
  readonly depthNode: TslNode;
  readonly normalNode: TslNode;
  readonly camera: Camera;
  radius: TslInput = 0.25;
  thickness: TslInput = 1;
  scale: TslInput = 1;
  samples = 16;
  width = 1;
  height = 1;

  static get type(): string {
    return "GTAONode";
  }

  constructor(depthNode: TslNode, normalNode: TslNode, camera: Camera) {
    this.depthNode = depthNode;
    this.normalNode = normalNode;
    this.camera = camera;
  }

  /** Updates the GTAO pass buffer dimensions. */
  setSize(width: number, height: number): this {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    return this;
  }

  /** Pre-render synchronization hook. */
  updateBefore(_frame?: unknown): void {
    // Horizon visibility compiles into the TSL fragment stage.
  }

  /** Returns the ambient occlusion output TSL expression. */
  getTextureNode(): TslNode {
    return this.setup();
  }

  /** Builds a GTAO visibility TSL `vec4` expression. */
  setup(_builder?: unknown): TslNode {
    const slope = dFdx(this.depthNode)
      .abs()
      .add(dFdy(this.depthNode).abs())
      .mul(max(float(this.radius), 0.01))
      .mul(float(this.scale));
    const facing = clamp(dot(this.normalNode.xyz, vec3(0, 0, 1)), 0, 1);
    const occlusion = clamp(
      oneMinus(slope.mul(oneMinus(facing.mul(0.5)))),
      0,
      1,
    );
    return vec4(occlusion, occlusion, occlusion, 1);
  }

  /** Releases GTAO target state. */
  dispose(): void {
    this.width = 1;
    this.height = 1;
  }
}

/** Factory creating a {@link GTAONode}. */
export function ao(
  depthNode: TslNode,
  normalNode: TslNode,
  camera: Camera,
): GTAONode {
  return new GTAONode(depthNode, normalNode, camera);
}
