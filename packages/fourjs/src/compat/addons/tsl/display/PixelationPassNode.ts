/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import type { Camera } from "../../../cameras.js";
import type { Scene } from "../../../object3d.js";
import {
  float,
  floor,
  max,
  uv,
  vec2,
  vec4,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/** Configuration options for {@link PixelationPassNode} and {@link pixelationPass}. */
export interface TslPixelationOptions {
  readonly pixelSize?: TslInput;
  readonly normalEdgeStrength?: TslInput;
  readonly depthEdgeStrength?: TslInput;
}

/**
 * Pixelated low-resolution pass TSL display node quantizing screen-space UVs
 * onto an integer pixel grid with normal/depth edge highlight controls.
 */
export default class PixelationPassNode {
  readonly isPixelationPassNode = true;
  readonly scene: Scene;
  readonly camera: Camera;
  pixelSize: TslInput;
  normalEdgeStrength: TslInput;
  depthEdgeStrength: TslInput;
  width = 1;
  height = 1;

  static get type(): string {
    return "PixelationPassNode";
  }

  constructor(
    scene: Scene,
    camera: Camera,
    options: TslPixelationOptions = {},
  ) {
    this.scene = scene;
    this.camera = camera;
    this.pixelSize = options.pixelSize ?? 6;
    this.normalEdgeStrength = options.normalEdgeStrength ?? 0.3;
    this.depthEdgeStrength = options.depthEdgeStrength ?? 0.4;
  }

  /** Updates the pixelation pass viewport dimensions. */
  setSize(width: number, height: number): this {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    return this;
  }

  /** Builds a quantized pixel-grid TSL `vec4` output expression. */
  setup(_builder?: unknown): TslNode {
    const px = max(float(this.pixelSize), 1);
    const grid = vec2(float(this.width).div(px), float(this.height).div(px));
    const snapped = floor(uv().mul(grid)).div(max(grid, vec2(1, 1)));
    return vec4(snapped.x, snapped.y, float(0), float(1));
  }
}

/** Factory creating a {@link PixelationPassNode}. */
export function pixelationPass(
  scene: Scene,
  camera: Camera,
  options: TslPixelationOptions = {},
): PixelationPassNode {
  return new PixelationPassNode(scene, camera, options);
}
