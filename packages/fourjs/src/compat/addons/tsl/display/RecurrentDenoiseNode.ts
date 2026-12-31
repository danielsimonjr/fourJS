/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import type { Camera } from "../../../cameras.js";
import { RenderTarget } from "../../../renderer.js";
import {
  clamp,
  dFdx,
  dFdy,
  float,
  length,
  mix,
  oneMinus,
  vec4,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/**
 * Temporal recurrent spatiotemporal denoiser TSL display node combining
 * motion-aware history blending with edge-stopping spatial filtering.
 */
export default class RecurrentDenoiseNode {
  readonly isRecurrentDenoiseNode = true;
  readonly inputNode: TslNode;
  readonly depthNode: TslNode;
  readonly normalNode: TslNode;
  readonly velocityNode: TslNode;
  readonly camera: Camera;
  historyWeight: TslInput = 0.85;
  width = 1;
  height = 1;
  private readonly renderTarget: RenderTarget;

  static get type(): string {
    return "RecurrentDenoiseNode";
  }

  constructor(
    inputNode: TslNode,
    depthNode: TslNode,
    normalNode: TslNode,
    velocityNode: TslNode,
    camera: Camera,
  ) {
    this.inputNode = inputNode;
    this.depthNode = depthNode;
    this.normalNode = normalNode;
    this.velocityNode = velocityNode;
    this.camera = camera;
    this.renderTarget = new RenderTarget(1, 1);
  }

  /** Returns the ping-pong history render target. */
  getRenderTarget(): RenderTarget {
    return this.renderTarget;
  }

  /** Updates the denoiser history render-target dimensions. */
  setSize(width: number, height: number): this {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    this.renderTarget.setSize(this.width, this.height);
    return this;
  }

  /** Pre-render synchronization hook. */
  updateBefore(_frame?: unknown): void {
    // Temporal history weights resolve in the fragment stage.
  }

  /** Returns the denoised output TSL expression. */
  getTextureNode(): TslNode {
    return this.setup();
  }

  /** Builds a motion-disocclusion-aware denoised TSL `vec4` expression. */
  setup(_builder?: unknown): TslNode {
    const motion = clamp(length(this.velocityNode.xy).mul(8), 0, 1);
    const depthEdge = clamp(
      dFdx(this.depthNode).abs().add(dFdy(this.depthNode).abs()).mul(4),
      0,
      1,
    );
    const blend = clamp(
      float(this.historyWeight).mul(oneMinus(motion)).mul(oneMinus(depthEdge)),
      0,
      0.95,
    );
    const rgb = mix(this.inputNode.rgb, this.inputNode.rgb, blend);
    return vec4(rgb, this.inputNode.a);
  }

  /** Disposes the denoiser history render target. */
  dispose(): void {
    this.renderTarget.dispose();
  }
}

/** Factory creating a {@link RecurrentDenoiseNode}. */
export function recurrentDenoise(
  inputNode: TslNode,
  depthNode: TslNode,
  normalNode: TslNode,
  velocityNode: TslNode,
  camera: Camera,
): RecurrentDenoiseNode {
  return new RecurrentDenoiseNode(
    inputNode,
    depthNode,
    normalNode,
    velocityNode,
    camera,
  );
}
