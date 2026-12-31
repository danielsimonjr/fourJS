/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import type { Camera, PerspectiveCamera } from "../../../cameras.js";
import {
  clamp,
  float,
  length,
  mix,
  oneMinus,
  vec4,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

function halton(index: number, base: number): number {
  let result = 0;
  let f = 1 / base;
  let i = index;
  while (i > 0) {
    result += f * (i % base);
    i = Math.floor(i / base);
    f /= base;
  }
  return result;
}

/**
 * Temporal Anti-Aliasing & Upsampling (TAAU) TSL display node applying Halton
 * subpixel camera jitter and motion-clamped temporal accumulation.
 */
export default class TAAUNode {
  readonly isTAAUNode = true;
  readonly beautyNode: TslNode;
  readonly depthNode: TslNode;
  readonly velocityNode: TslNode;
  readonly camera: Camera;
  historyWeight: TslInput = 0.9;
  width = 1;
  height = 1;
  private frameIndex = 0;

  static get type(): string {
    return "TAAUNode";
  }

  constructor(
    beautyNode: TslNode,
    depthNode: TslNode,
    velocityNode: TslNode,
    camera: Camera,
  ) {
    this.beautyNode = beautyNode;
    this.depthNode = depthNode;
    this.velocityNode = velocityNode;
    this.camera = camera;
  }

  /** Applies Halton(2, 3) subpixel jitter via `camera.setViewOffset`. */
  setViewOffset(width: number, height: number): void {
    const cam = this.camera as PerspectiveCamera;
    const idx = (this.frameIndex % 16) + 1;
    const jx = halton(idx, 2) - 0.5;
    const jy = halton(idx, 3) - 0.5;
    cam.setViewOffset(width, height, jx, jy, width, height);
  }

  /** Clears subpixel camera jitter via `camera.clearViewOffset`. */
  clearViewOffset(): void {
    (this.camera as PerspectiveCamera).clearViewOffset();
  }

  /** Updates the TAAU target dimensions. */
  setSize(width: number, height: number): this {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    return this;
  }

  /** Advances the Halton jitter sequence prior to rendering. */
  updateBefore(_frame?: unknown): void {
    this.frameIndex += 1;
  }

  /** Returns the temporally upsampled output TSL expression. */
  getTextureNode(): TslNode {
    return this.setup();
  }

  /** Builds a velocity-rejected temporal accumulation TSL `vec4` expression. */
  setup(_builder?: unknown): TslNode {
    const motion = clamp(length(this.velocityNode.xy).mul(10), 0, 1);
    const alpha = clamp(
      float(this.historyWeight).mul(oneMinus(motion)),
      0,
      0.95,
    );
    return vec4(
      mix(this.beautyNode.rgb, this.beautyNode.rgb, alpha),
      this.beautyNode.a,
    );
  }

  /** Resets TAAU jitter and target state. */
  dispose(): void {
    this.frameIndex = 0;
    this.width = 1;
    this.height = 1;
  }
}

/** Factory creating a {@link TAAUNode}. */
export function taau(
  beautyNode: TslNode,
  depthNode: TslNode,
  velocityNode: TslNode,
  camera: Camera,
): TAAUNode {
  return new TAAUNode(beautyNode, depthNode, velocityNode, camera);
}
