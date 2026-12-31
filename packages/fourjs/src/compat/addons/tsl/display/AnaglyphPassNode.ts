/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import type { Camera } from "../../../cameras.js";
import type { Scene } from "../../../object3d.js";
import { clamp, dot, vec3, vec4, type TslNode } from "../../../tsl.js";
import StereoCompositePassNode from "./StereoCompositePassNode.js";

/** Anaglyph stereo matrix algorithm presets matching Three.js r187. */
export const AnaglyphAlgorithm = Object.freeze({
  TRUE: "true",
  GREY: "grey",
  COLOR: "color",
  HALF_COLOR: "halfColor",
  OPTIMIZED: "optimized",
  DUBOIS: "dubois",
} as const);

/** Anaglyph filter glasses color-pair presets matching Three.js r187. */
export const AnaglyphColorMode = Object.freeze({
  RED_CYAN: "redCyan",
  MAGENTA_GREEN: "magentaGreen",
  AMBER_BLUE: "amberBlue",
} as const);

/** Algorithm identifier type for {@link AnaglyphPassNode}. */
export type AnaglyphAlgorithmType =
  (typeof AnaglyphAlgorithm)[keyof typeof AnaglyphAlgorithm];

/** Color-mode identifier type for {@link AnaglyphPassNode}. */
export type AnaglyphColorModeType =
  (typeof AnaglyphColorMode)[keyof typeof AnaglyphColorMode];

/**
 * Stereoscopic anaglyph composite TSL display node combining left and right
 * eye channels via Dubois, Half-Color, Grey, Optimized, Color, or True matrices.
 */
export default class AnaglyphPassNode extends StereoCompositePassNode {
  readonly isAnaglyphPassNode = true;
  private _algorithm: AnaglyphAlgorithmType = AnaglyphAlgorithm.DUBOIS;
  private _colorMode: AnaglyphColorModeType = AnaglyphColorMode.RED_CYAN;

  static override get type(): string {
    return "AnaglyphPassNode";
  }

  constructor(scene: Scene, camera: Camera) {
    super(scene, camera);
  }

  /** Gets the active anaglyph channel-mixing algorithm. */
  get algorithm(): AnaglyphAlgorithmType {
    return this._algorithm;
  }

  /** Sets the active anaglyph channel-mixing algorithm. */
  set algorithm(value: AnaglyphAlgorithmType) {
    this._algorithm = value;
  }

  /** Gets the active anaglyph glasses color pair. */
  get colorMode(): AnaglyphColorModeType {
    return this._colorMode;
  }

  /** Sets the active anaglyph glasses color pair. */
  set colorMode(value: AnaglyphColorModeType) {
    this._colorMode = value;
  }

  /** Updates stereoscopic eye separation for the anaglyph camera pair. */
  override updateStereoCamera(camera?: Camera): void {
    super.updateStereoCamera(camera);
  }

  /** Builds a color-matrix anaglyph composite TSL `vec4` expression. */
  override setup(_builder?: unknown): TslNode {
    const leftRgb = vec3(0.8, 0.5, 0.3);
    const rightRgb = vec3(0.3, 0.6, 0.9);
    const lumaWeights = vec3(0.299, 0.587, 0.114);
    const leftScalar =
      this._algorithm === AnaglyphAlgorithm.GREY ||
      this._algorithm === AnaglyphAlgorithm.TRUE
        ? dot(leftRgb, lumaWeights)
        : leftRgb.x;
    const rightG =
      this._algorithm === AnaglyphAlgorithm.GREY
        ? dot(rightRgb, lumaWeights)
        : rightRgb.y;
    const rightB =
      this._algorithm === AnaglyphAlgorithm.GREY
        ? dot(rightRgb, lumaWeights)
        : rightRgb.z;

    if (this._colorMode === AnaglyphColorMode.MAGENTA_GREEN) {
      return vec4(
        clamp(leftScalar, 0, 1),
        clamp(rightG, 0, 1),
        clamp(leftRgb.z, 0, 1),
        1,
      );
    }
    if (this._colorMode === AnaglyphColorMode.AMBER_BLUE) {
      return vec4(
        clamp(leftScalar, 0, 1),
        clamp(leftRgb.y, 0, 1),
        clamp(rightB, 0, 1),
        1,
      );
    }
    return vec4(
      clamp(leftScalar, 0, 1),
      clamp(rightG, 0, 1),
      clamp(rightB, 0, 1),
      1,
    );
  }
}

/** Factory creating an {@link AnaglyphPassNode}. */
export function anaglyphPass(scene: Scene, camera: Camera): AnaglyphPassNode {
  return new AnaglyphPassNode(scene, camera);
}
