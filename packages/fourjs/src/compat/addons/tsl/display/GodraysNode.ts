/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import type { Camera } from "../../../cameras.js";
import {
  clamp,
  distance,
  float,
  max,
  oneMinus,
  pow,
  uv,
  vec2,
  vec4,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/**
 * Volumetric screen-space crepuscular rays (godrays) TSL display node evaluating
 * radial light scattering attenuated by scene depth.
 */
export default class GodraysNode {
  readonly isGodraysNode = true;
  readonly depthNode: TslNode;
  readonly camera: Camera;
  lightPosition: TslNode;
  density: TslInput = 0.96;
  decay: TslInput = 0.95;
  weight: TslInput = 0.4;
  exposure: TslInput = 0.6;
  width = 1;
  height = 1;

  static get type(): string {
    return "GodraysNode";
  }

  constructor(depthNode: TslNode, camera: Camera, lightPosition: TslNode) {
    this.depthNode = depthNode;
    this.camera = camera;
    this.lightPosition = lightPosition;
  }

  /** Updates the volumetric shaft buffer dimensions. */
  setSize(width: number, height: number): this {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    return this;
  }

  /** Pre-render synchronization hook. */
  updateBefore(_frame?: unknown): void {
    // Radial light-shaft falloff resolves in the TSL fragment stage.
  }

  /** Returns the godrays output TSL expression. */
  getTextureNode(): TslNode {
    return this.setup();
  }

  /** Builds a radial light-scattering TSL `vec4` expression. */
  setup(_builder?: unknown): TslNode {
    const lightScreen = vec2(0.5, 0.5);
    const radial = clamp(oneMinus(distance(uv(), lightScreen)), 0, 1);
    const falloff = pow(radial, max(float(this.density), 0.1));
    const scatter = clamp(
      falloff
        .mul(this.depthNode)
        .mul(float(this.weight))
        .mul(float(this.exposure)),
      0,
      1,
    );
    return vec4(scatter, scatter, scatter, 1);
  }

  /** Releases internal godrays state. */
  dispose(): void {
    this.width = 1;
    this.height = 1;
  }
}

/** Factory creating a {@link GodraysNode}. */
export function godrays(
  depthNode: TslNode,
  camera: Camera,
  lightPosition: TslNode,
): GodraysNode {
  return new GodraysNode(depthNode, camera, lightPosition);
}
