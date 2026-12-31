/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import type { Camera } from "../../../cameras.js";
import type { Scene } from "../../../object3d.js";
import {
  clamp,
  float,
  floor,
  max,
  mod,
  uv,
  vec3,
  vec4,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/** Configuration options for {@link RetroPassNode} and {@link retroPass}. */
export interface TslRetroPassOptions {
  readonly resolutionScale?: number;
  readonly colorDepth?: TslInput;
  readonly ditherStrength?: TslInput;
}

/**
 * Low-resolution retro rasterizer pass TSL display node applying ordered
 * dithering and per-channel color quantization.
 */
export default class RetroPassNode {
  readonly isRetroPassNode = true;
  readonly scene: Scene;
  readonly camera: Camera;
  resolutionScale: number;
  colorDepth: TslInput;
  ditherStrength: TslInput;
  width = 320;
  height = 240;

  constructor(scene: Scene, camera: Camera, options: TslRetroPassOptions = {}) {
    this.scene = scene;
    this.camera = camera;
    this.resolutionScale = Math.max(
      0.05,
      Math.min(1, options.resolutionScale ?? 0.25),
    );
    this.colorDepth = options.colorDepth ?? 32;
    this.ditherStrength = options.ditherStrength ?? 0.5;
  }

  /** Synchronizes quantized retro target dimensions before rendering. */
  updateBefore(_frame?: unknown): void {
    this.width = Math.max(1, Math.floor(320 * this.resolutionScale));
    this.height = Math.max(1, Math.floor(240 * this.resolutionScale));
  }

  /** Builds a dithered and color-quantized TSL `vec4` expression. */
  setup(_builder?: unknown): TslNode {
    const coords = uv();
    const levels = max(float(this.colorDepth), 2);
    const dither = mod(
      floor(coords.x.mul(this.width)).add(floor(coords.y.mul(this.height))),
      2,
    )
      .sub(0.5)
      .mul(float(this.ditherStrength).div(levels));
    const base = vec3(coords.x, coords.y, 0.5).add(dither);
    const quantized = floor(clamp(base, 0, 1).mul(levels)).div(levels);
    return vec4(quantized, 1);
  }

  /** Resets retro pass target state. */
  dispose(): void {
    this.width = 1;
    this.height = 1;
  }
}

/** Factory creating a {@link RetroPassNode}. */
export function retroPass(
  scene: Scene,
  camera: Camera,
  options: TslRetroPassOptions = {},
): RetroPassNode {
  return new RetroPassNode(scene, camera, options);
}
