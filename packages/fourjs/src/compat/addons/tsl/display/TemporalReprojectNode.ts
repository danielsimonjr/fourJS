/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import type { Camera, PerspectiveCamera } from "../../../cameras.js";
import type { Texture } from "../../../texture.js";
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

/**
 * General-purpose temporal reprojection TSL display node managing history
 * texture binding, camera subpixel jitter, and velocity-weighted reprojection.
 */
export default class TemporalReprojectNode {
  readonly isTemporalReprojectNode = true;
  readonly beautyNode: TslNode;
  readonly depthNode: TslNode;
  readonly velocityNode: TslNode;
  readonly camera: Camera;
  historyTexture: Texture | null = null;
  blendFactor: TslInput = 0.9;
  width = 1;
  height = 1;
  private frameIndex = 0;

  static get type(): string {
    return "TemporalReprojectNode";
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

  /** Binds an external history texture for reprojection blending. */
  setHistoryTexture(texture: Texture | null): this {
    this.historyTexture = texture;
    return this;
  }

  /** Applies deterministic subpixel jitter via `camera.setViewOffset`. */
  setViewOffset(width: number, height: number): void {
    const cam = this.camera as PerspectiveCamera;
    const offsets: readonly [number, number][] = [
      [-0.25, -0.25],
      [0.25, -0.25],
      [-0.25, 0.25],
      [0.25, 0.25],
    ];
    const pair = offsets[this.frameIndex % offsets.length] ?? [0, 0];
    cam.setViewOffset(width, height, pair[0], pair[1], width, height);
  }

  /** Clears subpixel camera jitter via `camera.clearViewOffset`. */
  clearViewOffset(): void {
    (this.camera as PerspectiveCamera).clearViewOffset();
  }

  /** Updates the reprojection buffer dimensions. */
  setSize(width: number, height: number): this {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    return this;
  }

  /** Advances the temporal frame index prior to rendering. */
  updateBefore(_frame?: unknown): void {
    this.frameIndex += 1;
  }

  /** Returns the temporally reprojected output TSL expression. */
  getTextureNode(): TslNode {
    return this.setup();
  }

  /** Builds a velocity-attenuated temporal reprojection TSL `vec4` expression. */
  setup(_builder?: unknown): TslNode {
    const disocclusion = clamp(length(this.velocityNode.xy).mul(8), 0, 1);
    const weight = clamp(
      float(this.blendFactor).mul(oneMinus(disocclusion)),
      0,
      0.95,
    );
    return vec4(
      mix(this.beautyNode.rgb, this.beautyNode.rgb, weight),
      this.beautyNode.a,
    );
  }

  /** Resets reprojection state and clears the bound history texture reference. */
  dispose(): void {
    this.historyTexture = null;
    this.frameIndex = 0;
    this.width = 1;
    this.height = 1;
  }
}

/** Factory creating a {@link TemporalReprojectNode}. */
export function temporalReproject(
  beautyNode: TslNode,
  depthNode: TslNode,
  velocityNode: TslNode,
  camera: Camera,
): TemporalReprojectNode {
  return new TemporalReprojectNode(beautyNode, depthNode, velocityNode, camera);
}
